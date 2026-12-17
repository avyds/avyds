"use client";

import {
  useCallback,
  useEffect,
  useState,
  type RefObject,
} from "react";
import { focusFirstInvalidControl } from "@/lib/form-errors";

/**
 * Returns a trigger to call after a failed submit set the field errors.
 * The focus move happens after React commits the new error state, so the
 * controls are already rendered with `aria-invalid="true"`.
 */
export function useFocusFirstError(
  formRef: RefObject<HTMLFormElement | null>,
): () => void {
  const [requestId, setRequestId] = useState(0);

  useEffect(() => {
    if (requestId === 0) {
      return;
    }

    focusFirstInvalidControl(formRef.current);
  }, [formRef, requestId]);

  return useCallback(() => {
    setRequestId((current) => current + 1);
  }, []);
}
