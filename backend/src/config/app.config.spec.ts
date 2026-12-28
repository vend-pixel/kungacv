import {
  PLACEHOLDER_JWT_SECRET,
  isFirebaseConfigured,
  validateEnvironment,
} from '../../config/app.config';

describe('validateEnvironment', () => {
  const valid = {
    JWT_SECRET: 'a'.repeat(40),
    FIREBASE_PROJECT_ID: 'gen-lang-client-0860311931',
    FIREBASE_DATABASE_ID:
      'ai-studio-android-kungacvv-9a00b0bf-7293-46bf-9698-bb6e88fff89c',
    GCP_WORKLOAD_IDENTITY_PROVIDER:
      'projects/790579161243/locations/global/workloadIdentityPools/render/providers/render',
  };

  it('accepts complete configuration with Render workload identity federation', () => {
    expect(validateEnvironment(valid)).toBe(valid);
  });

  it('accepts service-account JSON for local development', () => {
    const env = {
      ...valid,
      GCP_WORKLOAD_IDENTITY_PROVIDER: undefined,
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
        project_id: 'gen-lang-client-0860311931',
        client_email: 'firebase-admin@example.test',
        private_key: 'private-key',
      }),
    };

    expect(validateEnvironment(env)).toBe(env);
  });

  it('recognizes Render Application Default Credentials as configured', () => {
    expect(
      isFirebaseConfigured({
        useApplicationDefaultCredentials: true,
      }),
    ).toBe(true);
  });

  it('rejects missing required Firebase configuration', () => {
    expect(() =>
      validateEnvironment({ ...valid, FIREBASE_DATABASE_ID: '' }),
    ).toThrow('FIREBASE_DATABASE_ID');
  });

  it('rejects missing Firebase credentials', () => {
    expect(() =>
      validateEnvironment({
        JWT_SECRET: valid.JWT_SECRET,
        FIREBASE_PROJECT_ID: valid.FIREBASE_PROJECT_ID,
        FIREBASE_DATABASE_ID: valid.FIREBASE_DATABASE_ID,
      }),
    ).toThrow('Missing Firebase credentials');
  });

  it('rejects the placeholder secret in production', () => {
    expect(() =>
      validateEnvironment({
        ...valid,
        NODE_ENV: 'production',
        JWT_SECRET: PLACEHOLDER_JWT_SECRET,
      }),
    ).toThrow('strong, non-placeholder');
  });
});
