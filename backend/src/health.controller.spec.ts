import { ServiceUnavailableException } from '@nestjs/common';
import { FirebaseService } from './modules/firebase/firebase.service';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  const firebaseService = {
    getFirestore: jest.fn(() => ({
      listCollections: jest.fn().mockResolvedValue([]),
    })),
  } as unknown as FirebaseService;
  const controller = new HealthController(firebaseService);

  beforeEach(() => {
    jest.clearAllMocks();
    (firebaseService.getFirestore as jest.Mock).mockReturnValue({
      listCollections: jest.fn().mockResolvedValue([]),
    });
  });

  it('reports an operational API', () => {
    const result = controller.check();

    expect(result.status).toBe('ok');
    expect(result.service).toBe('kungacv-api');
    expect(Number.isNaN(Date.parse(result.timestamp))).toBe(false);
  });

  it('reports readiness when Firestore is reachable', async () => {
    await expect(controller.ready()).resolves.toMatchObject({ status: 'ok' });
  });

  it('fails readiness when Firestore is unavailable', async () => {
    (firebaseService.getFirestore as jest.Mock).mockReturnValue({
      listCollections: jest.fn().mockRejectedValue(new Error('unavailable')),
    });

    await expect(controller.ready()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(controller.ready()).rejects.toMatchObject({
      response: {
        status: 'unavailable',
        dependency: 'firestore',
      },
    });
  });
});
