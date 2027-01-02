/** Names of files that often hold secrets, in lower case. What only shows how such a file is written holds none. */
const HOLDS = [
  /^\.env(?:rc)?(?:\..+)?$/,
  /^\.dev\.vars(?:\..+)?$/,
  /\.(?:pem|key|p8|p12|pfx|ppk|jks|keystore|tfvars|tfvars\.json|tfstate|tfstate\.backup)$/,
  /^id_(?:rsa|dsa|ecdsa|ed25519)/,
  /^\.?(?:npmrc|pypirc|netrc|pgpass|htpasswd)$/,
  /^(?:\.git-credentials|\.terraformrc|terraform\.rc)$/,
  /^\.?credentials(?:\..+)?$/,
  /^service-account.*\.json$/,
  /^(?:client_secret.*|application_default_credentials|.*firebase-adminsdk.*)\.json$/,
  /^secrets?\.(?:json|ya?ml|toml)$/,
];
const SAMPLE = /\.(?:example|sample|template|dist|defaults)$/;

/** Whether the file at this path may hold a secret, by its name or that of a folder. Agent Deck goes by the same names. */
export const maySecret = (path: string): boolean =>
  path
    .toLowerCase()
    .split("/")
    .some((name) => !SAMPLE.test(name) && HOLDS.some((pattern) => pattern.test(name)));
