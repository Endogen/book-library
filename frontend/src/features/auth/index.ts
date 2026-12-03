/** Public surface of the auth feature. Everything outside `features/auth` imports from here, never from a file inside. */
export { AuthMenu } from "./auth-menu"
export { AuthUiProvider, useAuthUi } from "./auth-ui"
export { LoginPage } from "./login-page"
export { PasswordField } from "./password-field"
export { validatePasswordChange, type PasswordChange, type PasswordErrors } from "./password-rules"
export { RequireAuth } from "./require-auth"
