import { ForbiddenException } from '@nestjs/common';
import { AdminDashboardController } from './admin-dashboard.controller';

describe('AdminDashboardController', () => {
  const dashboardService = { getDashboard: jest.fn() };
  const controller = new AdminDashboardController(dashboardService as any);

  beforeEach(() => jest.clearAllMocks());

  it('rejects non-admin roles', async () => {
    await expect(
      controller.getDashboard({ user: { role: 'user' } } as any),
    ).rejects.toThrow(ForbiddenException);
    expect(dashboardService.getDashboard).not.toHaveBeenCalled();
  });

  it('returns the dashboard for an authenticated admin', async () => {
    dashboardService.getDashboard.mockResolvedValue({ web: { users: 1 } });

    await expect(
      controller.getDashboard({ user: { role: 'admin' } } as any),
    ).resolves.toEqual({ web: { users: 1 } });
  });
});
