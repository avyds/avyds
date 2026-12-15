import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import type { MailMode } from '../../config/env.validation';
import type { MailMessage } from './mail.types';

interface LoggedMessage extends MailMessage {
  createdAt: string;
}

function notConfigured(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    code: 'EMAIL_NOT_CONFIGURED',
    message: 'email delivery is not configured',
  });
}

function deliveryFailed(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    code: 'EMAIL_DELIVERY_FAILED',
    message: 'email delivery failed',
  });
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly mode: MailMode;
  private readonly from: string;
  private readonly outboxDir: string;
  private readonly smtpHost: string;
  private readonly smtpPort: number;
  private readonly smtpSecure: boolean;
  private readonly smtpUser: string;
  private readonly smtpPassword: string;
  private transporter: Transporter | null = null;

  constructor(config: ConfigService) {
    this.mode = config.getOrThrow<MailMode>('MAIL_MODE');
    this.from = config.getOrThrow<string>('MAIL_FROM');
    this.outboxDir = resolve(
      process.cwd(),
      config.getOrThrow<string>('MAIL_OUTBOX_DIR'),
    );
    this.smtpHost = config.getOrThrow<string>('SMTP_HOST');
    this.smtpPort = config.getOrThrow<number>('SMTP_PORT');
    this.smtpSecure = config.getOrThrow<boolean>('SMTP_SECURE');
    this.smtpUser = config.getOrThrow<string>('SMTP_USER');
    this.smtpPassword = config.getOrThrow<string>('SMTP_PASSWORD');
  }

  get configured(): boolean {
    return this.mode !== 'disabled';
  }

  async send(message: MailMessage): Promise<void> {
    if (this.mode === 'disabled') {
      throw notConfigured();
    }

    if (this.mode === 'log') {
      await this.writeToOutbox(message);
      return;
    }

    try {
      await this.getTransporter().sendMail({
        from: this.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      });

      // Never log the recipient, subject or body: verification links contain
      // single-use tokens.
      this.logger.log('mail_sent channel=smtp');
    } catch (error) {
      this.logger.warn(
        `mail_send_failed errorName=${
          error instanceof Error ? error.name : 'UnknownError'
        }`,
      );
      throw deliveryFailed();
    }
  }

  private getTransporter(): Transporter {
    if (this.transporter) {
      return this.transporter;
    }

    this.transporter = nodemailer.createTransport({
      host: this.smtpHost,
      port: this.smtpPort,
      secure: this.smtpSecure,
      ...(this.smtpUser
        ? {
            auth: {
              user: this.smtpUser,
              pass: this.smtpPassword,
            },
          }
        : {}),
    });

    return this.transporter;
  }

  private async writeToOutbox(message: MailMessage): Promise<void> {
    await mkdir(this.outboxDir, { recursive: true, mode: 0o700 });

    const record: LoggedMessage = {
      ...message,
      createdAt: new Date().toISOString(),
    };
    const name = `mail-${Date.now()}-${randomUUID()}.json`;
    const path = join(this.outboxDir, name);

    await writeFile(path, JSON.stringify(record, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });

    // The filename is not sensitive; the body contains the token and is only
    // written to the local, git-ignored outbox.
    this.logger.log(`mail_outbox_written file=${name}`);
  }
}
