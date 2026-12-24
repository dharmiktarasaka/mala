import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private prisma: PrismaService) {}

  async getNotifications(userId: string, limit = 50) {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  async getUnreadCount(userId: string) {
    const count = await this.prisma.notification.count({
      where: { userId, isRead: false },
    });
    return { unreadCount: count };
  }

  async markAsRead(userId: string, notificationId: string) {
    await this.prisma.notification.updateMany({
      where: { id: notificationId, userId },
      data: { isRead: true },
    });
    return { success: true };
  }

  async markAllAsRead(userId: string) {
    await this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
    return { success: true };
  }

  async registerDeviceToken(userId: string, token: string, platform = 'ANDROID') {
    await this.prisma.deviceToken.upsert({
      where: {
        userId_token: { userId, token },
      },
      create: {
        userId,
        token,
        platform,
      },
      update: {
        platform,
        updatedAt: new Date(),
      },
    });
    return { success: true, message: 'Device token registered' };
  }

  async sendPushNotification(
    userId: string,
    title: string,
    body: string,
    data?: Record<string, any>,
  ) {
    try {
      const tokens = await this.prisma.deviceToken.findMany({
        where: { userId },
      });

      const expoTokens = tokens
        .map((t: any) => t.token)
        .filter((tok: string) => tok?.startsWith('ExponentPushToken['));

      if (expoTokens.length === 0) return { sent: 0 };

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (process.env.EXPO_ACCESS_TOKEN) {
        headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
      }

      const messages = expoTokens.map((to: string) => ({
        to,
        sound: 'default',
        title,
        body,
        data: data || {},
      }));

      const resp = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers,
        body: JSON.stringify(messages),
      });

      if (!resp.ok) {
        this.logger.warn(`Expo push dispatch returned status ${resp.status}`);
      }
      return { sent: expoTokens.length };
    } catch (err: any) {
      this.logger.warn(`Push notification dispatch failed: ${err.message}`);
      return { sent: 0 };
    }
  }
}

