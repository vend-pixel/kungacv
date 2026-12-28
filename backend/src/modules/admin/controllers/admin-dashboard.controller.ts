import {
  Controller,
  ForbiddenException,
  Get,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CustomRequest } from 'src/shared/interfaces';
import { AuthGuard } from 'src/shared/guards/auth.guard';
import { AdminDashboardService } from '../services/admin-dashboard.service';

@Controller('admin')
@UseGuards(AuthGuard)
export class AdminDashboardController {
  constructor(private readonly dashboardService: AdminDashboardService) {}

  @Get('dashboard')
  async getDashboard(@Req() request: CustomRequest) {
    this.assertAdmin(request);
    return this.dashboardService.getDashboard();
  }

  private assertAdmin(request: CustomRequest): void {
    if (request?.user?.role !== 'admin') {
      throw new ForbiddenException({ message: 'admin only' });
    }
  }
}
