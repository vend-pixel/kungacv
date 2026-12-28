import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { MobileAdminController } from './mobile-admin.controller';

describe('MobileAdminController', () => {
  const mobileAdminService = {
    getStatus: jest.fn(),
    listUsers: jest.fn(),
    getUser: jest.fn(),
    deleteUser: jest.fn(),
    listDocuments: jest.fn(),
    getDocument: jest.fn(),
    listApplications: jest.fn(),
    getApplication: jest.fn(),
    listReleases: jest.fn(),
    getRelease: jest.fn(),
    getConfig: jest.fn(),
    updateConfig: jest.fn(),
    listBugReports: jest.fn(),
    getBugReport: jest.fn(),
    updateBugReportStatus: jest.fn(),
    listAuditLogs: jest.fn(),
  };
  const controller = new MobileAdminController(mobileAdminService as any);
  const adminRequest = { user: { uid: 'admin-1', role: 'admin' } } as any;
  const userRequest = { user: { uid: 'user-1', role: 'user' } } as any;

  beforeEach(() => jest.clearAllMocks());

  it('rejects non-admin users before reading mobile status', () => {
    expect(() => controller.getStatus(userRequest)).toThrow(ForbiddenException);
    expect(mobileAdminService.getStatus).not.toHaveBeenCalled();
  });

  it('requires explicit confirmation and uses the JWT actor for deletion', async () => {
    expect(() =>
      controller.deleteUser('mobile-1', { confirm: 'false' }, adminRequest),
    ).toThrow(BadRequestException);
    expect(mobileAdminService.deleteUser).not.toHaveBeenCalled();

    await controller.deleteUser('mobile-1', { confirm: 'true' }, adminRequest);

    expect(mobileAdminService.deleteUser).toHaveBeenCalledWith(
      'mobile-1',
      'admin-1',
    );
  });

  it('passes the authenticated actor to mutation services', async () => {
    await controller.updateConfig(
      { announcementTitle: 'Hello' } as any,
      adminRequest,
    );
    await controller.updateBugReportStatus(
      'report-1',
      { status: 'triaged' } as any,
      adminRequest,
    );

    expect(mobileAdminService.updateConfig).toHaveBeenCalledWith(
      { announcementTitle: 'Hello' },
      'admin-1',
    );
    expect(mobileAdminService.updateBugReportStatus).toHaveBeenCalledWith(
      'report-1',
      'triaged',
      'admin-1',
    );
  });
});
