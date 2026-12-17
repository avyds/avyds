import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

export function adminInvalidRequest(message: string): BadRequestException {
  return new BadRequestException({ code: 'INVALID_REQUEST', message });
}

export function adminNotFound(message: string): NotFoundException {
  return new NotFoundException({ code: 'NOT_FOUND', message });
}

export function adminConflict(
  code: string,
  message: string,
): ConflictException {
  return new ConflictException({ code, message });
}

export function cannotModifySelf(): ConflictException {
  return adminConflict('CANNOT_MODIFY_SELF', 'cannot modify your own account');
}

export function lastAdmin(): ConflictException {
  return adminConflict('LAST_ADMIN', 'cannot remove the last administrator');
}

export function planHasActiveSubscriptions(): ConflictException {
  return adminConflict(
    'PLAN_HAS_ACTIVE_SUBSCRIPTIONS',
    'plan has active subscriptions',
  );
}

export function paymentNotRefundable(): ConflictException {
  return adminConflict('PAYMENT_NOT_REFUNDABLE', 'payment is not refundable');
}

export function jobNotRetryable(): ConflictException {
  return adminConflict('JOB_NOT_RETRYABLE', 'job is not retryable');
}

export function userDisabled(): ConflictException {
  return adminConflict(
    'USER_DISABLED',
    'cannot retry jobs for a disabled user',
  );
}

export function userDeletionRequested(): ConflictException {
  return adminConflict(
    'USER_DELETION_REQUESTED',
    'cannot retry jobs for a user pending deletion',
  );
}

export function emailNotConfigured(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    code: 'EMAIL_NOT_CONFIGURED',
    message: 'email delivery is not configured',
  });
}
