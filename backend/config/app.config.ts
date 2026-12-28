export const PLACEHOLDER_JWT_SECRET = 'your_secret_key_change_me';

export interface FirebaseConfig {
  projectId?: string;
  databaseId?: string;
  clientEmail?: string;
  privateKey?: string;
  serviceAccountJson?: string;
  credentialsPath?: string;
  useApplicationDefaultCredentials?: boolean;
}

export interface FirebaseServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  [key: string]: unknown;
}

export function normalizeFirebasePrivateKey(
  privateKey?: string,
): string | undefined {
  return privateKey?.replace(/\\n/g, '\n');
}

export function parseFirebaseServiceAccountJson(
  value?: string,
): FirebaseServiceAccount | undefined {
  if (!value?.trim()) return undefined;

  const candidates = [value.trim()];
  if (!value.trim().startsWith('{')) {
    try {
      candidates.push(Buffer.from(value.trim(), 'base64').toString('utf8'));
    } catch {
      return undefined;
    }
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (
        parsed &&
        typeof parsed === 'object' &&
        typeof parsed.project_id === 'string' &&
        typeof parsed.client_email === 'string' &&
        typeof parsed.private_key === 'string'
      ) {
        return {
          ...parsed,
          private_key: normalizeFirebasePrivateKey(parsed.private_key),
        };
      }
    } catch {
      // Try the next representation; malformed optional Firebase config must not block boot.
    }
  }

  return undefined;
}

export function isFirebaseConfigured(config: FirebaseConfig): boolean {
  if (parseFirebaseServiceAccountJson(config.serviceAccountJson)) return true;

  const hasInlineCredentials = Boolean(
    config.projectId?.trim() &&
      config.clientEmail?.trim() &&
      normalizeFirebasePrivateKey(config.privateKey)?.trim(),
  );

  return (
    hasInlineCredentials ||
    Boolean(config.credentialsPath?.trim()) ||
    config.useApplicationDefaultCredentials === true
  );
}

export function validateEnvironment(env: Record<string, unknown>) {
  const required = [
    ['JWT_SECRET', env.JWT_SECRET],
    ['FIREBASE_PROJECT_ID', env.FIREBASE_PROJECT_ID],
    ['FIREBASE_DATABASE_ID', env.FIREBASE_DATABASE_ID],
  ] as const;
  const missing = required
    .filter(([, value]) => !String(value || '').trim())
    .map(([key]) => key);
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}`,
    );
  }

  const hasFirebaseCredentials = Boolean(
    parseFirebaseServiceAccountJson(
      String(env.FIREBASE_SERVICE_ACCOUNT_JSON || ''),
    ) ||
      (env.FIREBASE_PROJECT_ID &&
        env.FIREBASE_CLIENT_EMAIL &&
        normalizeFirebasePrivateKey(String(env.FIREBASE_PRIVATE_KEY || ''))
          ?.trim()) ||
      env.FIREBASE_CREDENTIALS_PATH ||
      env.GOOGLE_APPLICATION_CREDENTIALS ||
      env.GCP_WORKLOAD_IDENTITY_PROVIDER ||
      String(env.FIREBASE_USE_APPLICATION_DEFAULT_CREDENTIALS || '') ===
        'true',
  );
  if (!hasFirebaseCredentials) {
    throw new Error(
      'Missing Firebase credentials: configure service-account credentials or Application Default Credentials',
    );
  }

  const nodeEnv = String(env.NODE_ENV || 'development');
  const jwtSecret = String(env.JWT_SECRET);
  if (
    nodeEnv === 'production' &&
    (jwtSecret === PLACEHOLDER_JWT_SECRET || jwtSecret.length < 32)
  ) {
    throw new Error(
      'JWT_SECRET must be a strong, non-placeholder secret in production',
    );
  }
  return env;
}

export default () => ({
  server: {
    host: process.env.SERVER_HOST || '0.0.0.0',
    port: process.env.PORT || process.env.SERVER_PORT || 3000,
  },

  jsonwebtoken: {
    jwt_secret: process.env.JWT_SECRET,
  },
  paychangu: {
    secret_key: process.env.PAYCHANGU_SECRET_KEY,
    webhook_secret:
      process.env.PAYCHANGU_WEBHOOK_SECRET || process.env.PAYCHANGU_SECRET_KEY,
    pro_price_mwk: Number(process.env.PAYCHANGU_PRO_PRICE_MWK) || 5000,
    pro_pass_days: Number(process.env.PAYCHANGU_PRO_PASS_DAYS) || 30,
  },
  firebase: {
    projectId: process.env.FIREBASE_PROJECT_ID,
    databaseId: process.env.FIREBASE_DATABASE_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: normalizeFirebasePrivateKey(process.env.FIREBASE_PRIVATE_KEY),
    serviceAccountJson: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    credentialsPath: process.env.FIREBASE_CREDENTIALS_PATH,
    useApplicationDefaultCredentials: Boolean(
      process.env.GOOGLE_APPLICATION_CREDENTIALS ||
        process.env.GCP_WORKLOAD_IDENTITY_PROVIDER ||
        process.env.FIREBASE_USE_APPLICATION_DEFAULT_CREDENTIALS === 'true',
    ),
  },
  cloudinary: {
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    folder: process.env.CLOUDINARY_FOLDER || 'kungacv/templates',
  },
  client_url: process.env.CLIENT_URL || 'http://localhost:3001',
  cors_extra_origins: process.env.CORS_ORIGINS || '',
  admin_signup_token: process.env.ADMIN_SIGNUP_TOKEN,
  env: process.env.NODE_ENV || 'development',
});
