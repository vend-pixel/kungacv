import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from 'src/shared/guards/auth.guard';
import { CustomRequest } from 'src/shared/interfaces';
import {
  ConfirmMobileUserDeleteDto,
  MobileListQueryDto,
  UpdateBugReportStatusDto,
  UpdateMobileConfigDto,
} from './mobile-admin.dto';
import { MobileAdminService } from './mobile-admin.service';

@Controller('admin/mobile')
@UseGuards(AuthGuard)
export class MobileAdminController {
  constructor(private readonly mobileAdminService: MobileAdminService) {}

  @Get('status')
  getStatus(@Req() request: CustomRequest) {
    this.assertAdmin(request);
    return this.mobileAdminService.getStatus();
  }

  @Get('users')
  listUsers(@Query() query: MobileListQueryDto, @Req() request: CustomRequest) {
    this.assertAdmin(request);
    return this.mobileAdminService.listUsers(query);
  }

  @Get('users/:uid')
  getUser(@Param('uid') uid: string, @Req() request: CustomRequest) {
    this.assertAdmin(request);
    return this.mobileAdminService.getUser(uid);
  }

  @Delete('users/:uid')
  deleteUser(
    @Param('uid') uid: string,
    @Query() query: ConfirmMobileUserDeleteDto,
    @Req() request: CustomRequest,
  ) {
    this.assertAdmin(request);
    if (query.confirm !== 'true') {
      throw new BadRequestException(
        'Pass confirm=true to delete a mobile user',
      );
    }
    return this.mobileAdminService.deleteUser(uid, request.user.uid);
  }

  @Get('documents')
  listDocuments(
    @Query() query: MobileListQueryDto,
    @Req() request: CustomRequest,
  ) {
    this.assertAdmin(request);
    return this.mobileAdminService.listDocuments(query);
  }

  @Get('documents/:userId/:documentId')
  getDocument(
    @Param('userId') userId: string,
    @Param('documentId') documentId: string,
    @Req() request: CustomRequest,
  ) {
    this.assertAdmin(request);
    return this.mobileAdminService.getDocument(userId, documentId);
  }

  @Get('applications')
  listApplications(
    @Query() query: MobileListQueryDto,
    @Req() request: CustomRequest,
  ) {
    this.assertAdmin(request);
    return this.mobileAdminService.listApplications(query);
  }

  @Get('applications/:userId/:applicationId')
  getApplication(
    @Param('userId') userId: string,
    @Param('applicationId') applicationId: string,
    @Req() request: CustomRequest,
  ) {
    this.assertAdmin(request);
    return this.mobileAdminService.getApplication(userId, applicationId);
  }

  @Get('releases')
  listReleases(
    @Query() query: MobileListQueryDto,
    @Req() request: CustomRequest,
  ) {
    this.assertAdmin(request);
    return this.mobileAdminService.listReleases(query);
  }

  @Get('releases/:id')
  getRelease(@Param('id') id: string, @Req() request: CustomRequest) {
    this.assertAdmin(request);
    return this.mobileAdminService.getRelease(id);
  }

  @Get('config')
  getConfig(@Req() request: CustomRequest) {
    this.assertAdmin(request);
    return this.mobileAdminService.getConfig();
  }

  @Put('config')
  updateConfig(
    @Body() payload: UpdateMobileConfigDto,
    @Req() request: CustomRequest,
  ) {
    this.assertAdmin(request);
    return this.mobileAdminService.updateConfig(payload, request.user.uid);
  }

  @Get('bug-reports')
  listBugReports(
    @Query() query: MobileListQueryDto,
    @Req() request: CustomRequest,
  ) {
    this.assertAdmin(request);
    return this.mobileAdminService.listBugReports(query);
  }

  @Get('bug-reports/:id')
  getBugReport(@Param('id') id: string, @Req() request: CustomRequest) {
    this.assertAdmin(request);
    return this.mobileAdminService.getBugReport(id);
  }

  @Patch('bug-reports/:id/status')
  updateBugReportStatus(
    @Param('id') id: string,
    @Body() payload: UpdateBugReportStatusDto,
    @Req() request: CustomRequest,
  ) {
    this.assertAdmin(request);
    return this.mobileAdminService.updateBugReportStatus(
      id,
      payload.status,
      request.user.uid,
    );
  }

  @Get('audit-logs')
  listAuditLogs(
    @Query() query: MobileListQueryDto,
    @Req() request: CustomRequest,
  ) {
    this.assertAdmin(request);
    return this.mobileAdminService.listAuditLogs(query);
  }

  private assertAdmin(request: CustomRequest): void {
    if (request?.user?.role !== 'admin') {
      throw new ForbiddenException({ message: 'admin only' });
    }
  }
}
