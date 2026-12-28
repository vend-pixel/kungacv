import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { FirebaseService } from './modules/firebase/firebase.service';

@Controller('health')
export class HealthController {
  constructor(private readonly firebaseService: FirebaseService) {}

  @Get()
  check() {
    return this.live();
  }

  @Get('live')
  live() {
    return {
      status: 'ok',
      service: 'kungacv-api',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  async ready() {
    try {
      await this.firebaseService.getFirestore().listCollections();
    } catch {
      throw new ServiceUnavailableException({
        status: 'unavailable',
        service: 'kungacv-api',
        dependency: 'firestore',
      });
    }

    return this.live();
  }
}
