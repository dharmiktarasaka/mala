import { Injectable, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

export interface UpgradeSubscriptionDto {
  platform: 'RAZORPAY' | 'GOOGLE_PLAY' | 'APPLE_IAP';
  purchaseToken: string;
  productId: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  razorpaySignature?: string;
}

@Injectable()
export class SubscriptionsService {
  constructor(private prisma: PrismaService) {}

  async createRazorpayOrder(userId: string, amountInPaise = 19900) {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      throw new ServiceUnavailableException(
        'Payment gateway is not configured. Please attach RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.',
      );
    }

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const resp = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountInPaise,
        currency: 'INR',
        receipt: `mala_sub_${userId}_${Date.now()}`,
      }),
    });

    if (!resp.ok) {
      throw new BadRequestException('Unable to create Razorpay payment order');
    }

    const order: any = await resp.json();
    return {
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId,
    };
  }

  async getCurrentSubscription(userId: string) {
    const sub = await this.prisma.subscription.findFirst({
      where: { userId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
    });

    if (!sub) {
      return {
        plan: 'FREE',
        status: 'ACTIVE',
        isPremium: false,
        features: [
          'Basic Mala Counter',
          'Digital Mala Wallet',
          'Send & Receive Mala',
          'Spiritual Community Feed',
        ],
      };
    }

    const isPremium = sub.plan === 'PREMIUM';
    return {
      plan: sub.plan,
      status: sub.status,
      startDate: sub.startDate,
      endDate: sub.endDate,
      platform: sub.platform,
      isPremium,
      features: isPremium
        ? [
            'All Free Features',
            'Advanced Mala Analytics & Heatmaps',
            'Exclusive Vedic & Rudraksha Themes',
            'Detailed Practice Sadhana Reports',
            'Golden Devotee Profile Badge',
            'Unlimited Audio & Haptic Customization',
          ]
        : [
            'Basic Mala Counter',
            'Digital Mala Wallet',
            'Send & Receive Mala',
            'Spiritual Community Feed',
          ],
    };
  }

  async upgradeToPremium(userId: string, dto: UpgradeSubscriptionDto) {
    if (!dto.productId) {
      throw new BadRequestException('Missing productId');
    }

    let verifiedTransactionId = dto.purchaseToken;

    if (dto.platform === 'RAZORPAY') {
      const keySecret = process.env.RAZORPAY_KEY_SECRET;
      if (!keySecret) {
        throw new ServiceUnavailableException(
          'Razorpay is not configured. Please attach RAZORPAY_KEY_SECRET.',
        );
      }
      if (!dto.razorpayOrderId || !dto.razorpayPaymentId || !dto.razorpaySignature) {
        throw new BadRequestException('Missing Razorpay payment signature fields');
      }
      const expectedSig = crypto
        .createHmac('sha256', keySecret)
        .update(`${dto.razorpayOrderId}|${dto.razorpayPaymentId}`)
        .digest('hex');
      if (expectedSig !== dto.razorpaySignature) {
        throw new BadRequestException('Invalid Razorpay payment signature');
      }
      verifiedTransactionId = dto.razorpayPaymentId;
    } else {
      if (!dto.purchaseToken) {
        throw new BadRequestException('Invalid store purchase receipt');
      }
      if (process.env.NODE_ENV === 'production') {
        throw new ServiceUnavailableException(
          'Direct store receipt verification requires RAZORPAY or configured Apple/Google billing credentials in production.',
        );
      }
    }

    const now = new Date();
    const oneYearLater = new Date();
    oneYearLater.setFullYear(now.getFullYear() + 1);

    const subscription = await this.prisma.subscription.create({
      data: {
        userId,
        plan: 'PREMIUM',
        status: 'ACTIVE',
        platform: dto.platform,
        startDate: now,
        endDate: oneYearLater,
        autoRenew: true,
        originalTransactionId: verifiedTransactionId,
      },
    });

    return {
      success: true,
      message: 'Devotee Premium unlocked successfully! Narayan Narayan.',
      subscription,
    };
  }
}

