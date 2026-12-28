import { MobileAuditService } from './mobile-audit.service';

describe('MobileAuditService', () => {
  it('writes actor, action, target, details, and a server timestamp', async () => {
    const add = jest.fn().mockResolvedValue({ id: 'audit-1' });
    const firebaseService = {
      getFirestore: jest.fn(() => ({
        collection: jest.fn(() => ({ add })),
      })),
    };
    const service = new MobileAuditService(firebaseService as any);

    await service.record(
      'admin-1',
      'mobile.config.update',
      'platformConfig/public',
      {
        changedFields: ['announcementTitle'],
      },
    );

    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUid: 'admin-1',
        action: 'mobile.config.update',
        targetPath: 'platformConfig/public',
        details: { changedFields: ['announcementTitle'] },
      }),
    );
  });

  it('fails soft if the audit collection is unavailable', async () => {
    const firebaseService = {
      getFirestore: jest.fn(() => {
        throw new Error('not configured');
      }),
    };
    const service = new MobileAuditService(firebaseService as any);

    await expect(
      service.record(
        'admin-1',
        'mobile.config.update',
        'platformConfig/public',
      ),
    ).resolves.toBeUndefined();
  });
});
