import { Injectable, Logger } from '@nestjs/common';
import { FieldValue } from 'firebase-admin/firestore';
import { FirebaseService } from 'src/modules/firebase/firebase.service';

@Injectable()
export class MobileAuditService {
  private readonly logger = new Logger(MobileAuditService.name);

  constructor(private readonly firebaseService: FirebaseService) {}

  async record(
    actorUid: string,
    action: string,
    targetPath: string,
    details: Record<string, unknown> = {},
  ): Promise<void> {
    try {
      await this.firebaseService
        .getFirestore()
        .collection('adminAuditLogs')
        .add({
          actorUid,
          action,
          targetPath,
          details,
          createdAt: FieldValue.serverTimestamp(),
        });
    } catch {
      this.logger.warn(
        JSON.stringify({ event: 'mobile_admin_audit_write_failed', action }),
      );
    }
  }
}
