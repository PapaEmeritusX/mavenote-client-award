import type { OnboardingProfileRequest } from '~/types/api/client'

/** The backend caps both names at 100 characters. */
export const NAME_MAX_LENGTH = 100

export interface ProfileFormInput {
  firstName: string
  lastName: string
}

export type ProfileFormResult =
  | { ok: true; body: Omit<OnboardingProfileRequest, 'termsAccepted'> }
  | { ok: false; field: 'firstName' | 'lastName'; error: string }

/**
 * Mirrors the backend's own validation so the user gets a message that names
 * the problem.
 *
 * This is not belt-and-braces. The profile endpoint's 400 carries no error
 * code — the backend documents none — so anything that reaches the server can
 * only ever be rendered as the generic "something went wrong", which tells a
 * user who left their name blank nothing at all. Catching it here is the only
 * way to say what is actually wrong.
 *
 * Pure so the policy is testable without a component, matching clientStage.ts.
 * `error` is an i18n key, following join.vue's convention of storing a key in
 * the error ref and rendering t(error).
 */
export function validateProfile(input: ProfileFormInput): ProfileFormResult {
  const firstName = input.firstName.trim()
  const lastName = input.lastName.trim()

  if (!firstName) {
    return { ok: false, field: 'firstName', error: 'onboarding.firstNameRequired' }
  }

  // Length is measured after trimming, so padding cannot fail a name that is
  // comfortably under the limit once sent.
  if (firstName.length > NAME_MAX_LENGTH) {
    return { ok: false, field: 'firstName', error: 'onboarding.nameTooLong' }
  }

  if (lastName.length > NAME_MAX_LENGTH) {
    return { ok: false, field: 'lastName', error: 'onboarding.nameTooLong' }
  }

  // Blank is stored as null server-side. Sending '' would leave the client and
  // the server disagreeing about what was saved until the next GET /me.
  return { ok: true, body: { firstName, lastName: lastName || null } }
}
