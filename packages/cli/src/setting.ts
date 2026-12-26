/**
 * What the environment sets for this command: ROLLTOP_PROFILE and so on. Up to 0.10 the command was called `artifact` and
 * its settings ARTIFACT_PROFILE and so on, which it reads where the new one is not there.
 */
export const setting = (
  name: "PROFILE" | "PROJECT" | "BROWSER" | "KEYRING" | "GCLOUD",
  env: NodeJS.ProcessEnv = process.env,
): string | undefined => env[`ROLLTOP_${name}`] ?? env[`ARTIFACT_${name}`];
