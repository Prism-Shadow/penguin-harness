/**
 * The Settings pages' preferences as PUT /api/me/prefs accepts them: shape only.
 *
 * Moved to the auth domain library
 * (@prismshadow/penguin-library-auth/account-settings, services+routes restack S14); this
 * file re-exports the moved shapes for the server's own import paths.
 */
export {
  validateAccountSettings,
  type BackgroundSettingsDto,
} from "@prismshadow/penguin-library-auth/account-settings";
