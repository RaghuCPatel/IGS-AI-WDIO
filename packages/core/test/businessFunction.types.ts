// Compile-time tests for BFOutput (type-checked by `npm run typecheck`, never executed).
// Each @ts-expect-error MUST produce an error — if the contract ever stops rejecting a case,
// tsc reports the directive as unused and the typecheck fails.
import type { BFOutput } from "../src/index";

// ✓ Real login-screen output shapes (copied from an app repo's login Business Functions) fit.
export type LoginOutput = BFOutput<{
  landingHeading: string;
  validationMessage: string;
  isLoginScreenVisible: boolean;
}>;
export type LogoutOutput = BFOutput<{ loginScreenVisible: boolean }>;
export type LoginFormFieldsOutput = BFOutput<{
  isEmailFieldVisible: boolean;
  isPasswordFieldVisible: boolean;
  emailFieldLabel: string;
  passwordFieldLabel: string;
}>;
export type PasswordMaskOutput = BFOutput<{ passwordFieldType: string }>;

// ✓ master prompt §7.2.1's correct example, and counts / nested values.
export type ContactCreationOutput = BFOutput<{
  successMessage: string;
  errorMessage: string;
  contactName: string;
  timestamp: string;
}>;
export type RowCountOutput = BFOutput<{
  rowCount: number;
  headers: string[];
  first: { id: string };
}>;

// ✓ `message` is required and must be a string.
export const ok: PasswordMaskOutput = {
  passwordFieldType: "password",
  message: "read type",
};
// @ts-expect-error — message missing
export const noMessage: PasswordMaskOutput = { passwordFieldType: "password" };
export const numericMessage: PasswordMaskOutput = {
  passwordFieldType: "password",
  // @ts-expect-error — message must be a string
  message: 1,
};

// ✗ a success flag is a verdict, not a UI value — rejected in every form.
// @ts-expect-error — success: boolean
export type Bad1 = BFOutput<{ success: boolean }>;
// @ts-expect-error — optional success flag
export type Bad2 = BFOutput<{ success?: boolean; toast: string }>;
// @ts-expect-error — a success flag next to real values is still rejected
export type Bad3 = BFOutput<{ success: boolean; alertMessage: string; message: string }>;
// @ts-expect-error — a string "success" is still a manufactured verdict field
export type Bad4 = BFOutput<{ success: string }>;
