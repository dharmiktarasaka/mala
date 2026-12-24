import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  ServiceUnavailableException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import mongoose from 'mongoose';
import { PrismaService } from '../../prisma/prisma.service';
import { RegisterDto, LoginDto, RefreshTokenDto, VerifyOtpDto } from './dto/auth.dto';

interface OtpRecord {
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private otpStore = new Map<string, OtpRecord>();

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
  ) {}

  async register(dto: RegisterDto) {
    const normalizedEmail = dto.email.toLowerCase().trim();
    let finalUsername = dto.username ? dto.username.toLowerCase().trim() : '';

    if (!finalUsername) {
      const emailPrefix = normalizedEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '_');
      finalUsername = `${emailPrefix}_${Math.floor(100 + Math.random() * 900)}`;
    }

    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email: normalizedEmail },
          { username: finalUsername },
          dto.phone ? { phone: dto.phone } : undefined,
        ].filter(Boolean) as any,
      },
    });

    if (existing) {
      if (existing.email === normalizedEmail) {
        throw new ConflictException('This email address is already registered. Please log in.');
      }
      if (existing.username === finalUsername) {
        throw new ConflictException('Username is already taken. Please choose another username.');
      }
      if (dto.phone && existing.phone === dto.phone) {
        throw new ConflictException('Phone number is already registered.');
      }
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(dto.password, salt);

    // Generate unique 6-digit numeric Devotee ID (e.g. 108429, 582910)
    let devoteeId = String(Math.floor(100000 + Math.random() * 900000));
    for (let i = 0; i < 5; i++) {
      const collision = await this.prisma.user.findFirst({
        where: {
          OR: [{ id: devoteeId }, { devoteeId }] as any,
        },
      });
      if (!collision) break;
      devoteeId = String(Math.floor(100000 + Math.random() * 900000));
    }

    // Create user with atomic profile, wallet, ledger account, stats & subscription
    const newUser: any = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          id: devoteeId,
          devoteeId,
          username: finalUsername,
          email: normalizedEmail,
          phone: dto.phone ? dto.phone.trim() : undefined,
          passwordHash,
          role: 'USER',
          status: 'ACTIVE',
        } as any,
      });

      await tx.userProfile.create({
        data: {
          userId: user.id,
          displayName: dto.displayName,
          bio: 'Narayan Narayan | Dedicated Mala Practitioner',
        },
      });

      const wallet = await tx.wallet.create({
        data: {
          userId: user.id,
          balance: 0,
          totalEarned: 0,
          totalReceived: 0,
          totalSent: 0,
        },
      });

      // Default ledger account for the wallet
      await tx.ledgerAccount.create({
        data: {
          walletId: wallet.id,
          accountType: 'USER_AVAILABLE',
          currency: 'MALA',
          balance: 0,
        },
      });

      await tx.practiceStatistics.create({
        data: {
          userId: user.id,
          currentDailyCount: 0,
          lifetimeCount: 0,
          currentStreakDays: 0,
          longestStreakDays: 0,
        },
      });

      await tx.subscription.create({
        data: {
          userId: user.id,
          plan: 'FREE',
          status: 'ACTIVE',
        },
      });

      return user;
    });

    const tokens = await this.generateTokens(newUser.id, newUser.username, newUser.role);
    await this.updateRefreshToken(newUser.id, tokens.refreshToken);

    return {
      user: {
        id: newUser.id,
        devoteeId: newUser.devoteeId || newUser.id,
        username: newUser.username,
        email: newUser.email,
        phone: newUser.phone,
        role: newUser.role,
        displayName: dto.displayName,
        walletBalance: 0,
      },
      ...tokens,
    };
  }

  async login(dto: LoginDto) {
    const identifier = dto.identifier.toLowerCase().trim();
    const user: any = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: identifier },
          { email: identifier },
          { devoteeId: dto.identifier.trim() },
          { id: dto.identifier.trim() },
          { phone: dto.identifier.trim() },
        ],
      } as any,
      include: {
        profile: true,
        wallet: true,
      },
    });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('No devotee account found with this email or username. Please register first.');
    }

    if (user.status !== 'ACTIVE') {
      throw new UnauthorizedException(`Account is ${user.status.toLowerCase()}`);
    }

    const isMatch = await bcrypt.compare(dto.password, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedException('Incorrect password. Please verify your password and try again.');
    }

    const tokens = await this.generateTokens(user.id, user.username, user.role);
    await this.updateRefreshToken(user.id, tokens.refreshToken);

    const currentBalance = user.wallet?.balance ?? 0;

    return {
      user: {
        id: user.id,
        devoteeId: user.devoteeId || user.id,
        username: user.username,
        email: user.email,
        phone: user.phone,
        role: user.role,
        displayName: user.profile?.displayName || user.username,
        avatarUrl: user.profile?.avatarUrl,
        walletBalance: currentBalance,
      },
      ...tokens,
    };
  }

  async refreshTokens(dto: RefreshTokenDto) {
    try {
      const decoded = this.jwtService.verify(dto.refreshToken, {
        secret: process.env.JWT_REFRESH_SECRET || 'mala-super-secure-refresh-key-2026',
      });

      const user = await this.prisma.user.findUnique({
        where: { id: decoded.sub },
      });

      if (!user || !user.refreshToken) {
        throw new UnauthorizedException('Access Denied');
      }

      const isTokenValid = await bcrypt.compare(dto.refreshToken, user.refreshToken);
      if (!isTokenValid) {
        throw new UnauthorizedException('Access Denied: Invalid refresh token');
      }

      const tokens = await this.generateTokens(user.id, user.username, user.role);
      await this.updateRefreshToken(user.id, tokens.refreshToken);

      return tokens;
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
  }

  async requestOtp(rawPhone: string) {
    const phone = rawPhone.trim();
    if (!phone || phone.length < 8) {
      throw new BadRequestException('Please enter a valid mobile number with country code');
    }

    const code = String(crypto.randomInt(100000, 999999));
    const codeHash = await bcrypt.hash(code, 8);
    const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes
    const record: OtpRecord = { codeHash, expiresAt, attempts: 0 };

    this.otpStore.set(phone, record);
    if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
      try {
        await mongoose.connection.db
          .collection('otp_codes')
          .updateOne({ phone }, { $set: { phone, ...record } }, { upsert: true });
      } catch {}
    }

    const twilioSid = process.env.TWILIO_ACCOUNT_SID;
    const twilioToken = process.env.TWILIO_AUTH_TOKEN;
    const twilioFrom = process.env.TWILIO_PHONE_NUMBER;
    const msg91Key = process.env.MSG91_AUTH_KEY;
    const msg91TemplateId = process.env.MSG91_TEMPLATE_ID;

    if (twilioSid && twilioToken && twilioFrom) {
      const authHeader = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
      const body = new URLSearchParams({
        To: phone,
        From: twilioFrom,
        Body: `Your MALA verification code is ${code}. Valid for 5 minutes.`,
      });
      const resp = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
        },
      );
      if (!resp.ok) {
        const errText = await resp.text();
        this.logger.error(`Twilio SMS failed: ${errText}`);
        throw new ServiceUnavailableException('Failed to send OTP SMS. Please try again.');
      }
      return { success: true, message: 'OTP sent to your mobile number via SMS.' };
    }

    if (msg91Key && msg91TemplateId) {
      const resp = await fetch('https://control.msg91.com/api/v5/otp', {
        method: 'POST',
        headers: {
          authkey: msg91Key,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          template_id: msg91TemplateId,
          mobile: phone.replace(/^\+/, ''),
          otp: code,
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text();
        this.logger.error(`MSG91 SMS failed: ${errText}`);
        throw new ServiceUnavailableException('Failed to send OTP SMS. Please try again.');
      }
      return { success: true, message: 'OTP sent to your mobile number via SMS.' };
    }

    if (process.env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException(
        'SMS OTP provider is not configured. Please attach TWILIO_* or MSG91_* environment variables.',
      );
    }

    this.logger.warn(`[DEV ONLY] OTP for ${phone}: ${code} (expires in 5m)`);
    return {
      success: true,
      message: 'OTP generated (development mode — check server logs).',
      phone,
    };
  }

  async verifyOtpAndLogin(dto: VerifyOtpDto) {
    const phone = dto.phone.trim();
    let record = this.otpStore.get(phone);

    if (!record && mongoose.connection.readyState === 1 && mongoose.connection.db) {
      try {
        const doc = await mongoose.connection.db.collection('otp_codes').findOne({ phone });
        if (doc) {
          record = {
            codeHash: doc.codeHash,
            expiresAt: doc.expiresAt,
            attempts: doc.attempts || 0,
          };
        }
      } catch {}
    }

    if (!record) {
      throw new BadRequestException('No OTP requested for this phone number. Please request a new OTP.');
    }

    if (Date.now() > record.expiresAt) {
      this.otpStore.delete(phone);
      throw new BadRequestException('OTP has expired. Please request a new one.');
    }

    if (record.attempts >= 5) {
      this.otpStore.delete(phone);
      throw new BadRequestException('Too many failed attempts. Please request a new OTP.');
    }

    const isMatch = await bcrypt.compare(dto.otp.trim(), record.codeHash);
    if (!isMatch) {
      record.attempts += 1;
      this.otpStore.set(phone, record);
      throw new BadRequestException('Invalid verification code');
    }

    this.otpStore.delete(phone);
    if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
      try {
        await mongoose.connection.db.collection('otp_codes').deleteOne({ phone });
      } catch {}
    }
    let user = await this.prisma.user.findUnique({
      where: { phone },
      include: { profile: true, wallet: true },
    });

    if (!user) {
      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      const generatedUsername = `seeker_${randomSuffix}`;

      user = await this.prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: {
            phone,
            username: generatedUsername,
            isPhoneVerified: true,
            role: 'USER',
          },
        });

        await tx.userProfile.create({
          data: {
            userId: u.id,
            displayName: dto.displayName || `Seeker ${randomSuffix}`,
          },
        });

        const wallet = await tx.wallet.create({
          data: {
            userId: u.id,
            balance: 0,
          },
        });

        await tx.ledgerAccount.create({
          data: {
            walletId: wallet.id,
            accountType: 'USER_AVAILABLE',
            currency: 'MALA',
            balance: 0,
          },
        });

        await tx.practiceStatistics.create({
          data: {
            userId: u.id,
          },
        });

        return tx.user.findUnique({
          where: { id: u.id },
          include: { profile: true, wallet: true },
        }) as any;
      });
    }

    const tokens = await this.generateTokens(user!.id, user!.username, user!.role);
    await this.updateRefreshToken(user!.id, tokens.refreshToken);

    return {
      user: {
        id: user!.id,
        username: user!.username,
        phone: user!.phone,
        role: user!.role,
        displayName: user!.profile?.displayName,
        walletBalance: user!.wallet?.balance || 0,
      },
      ...tokens,
    };
  }

  async logout(userId: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { refreshToken: null },
    });
    return { success: true, message: 'Logged out successfully' };
  }

  private async generateTokens(userId: string, username: string, role: string) {
    const payload = { sub: userId, username, role };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, {
        secret: process.env.JWT_SECRET || 'mala-super-secure-jwt-secret-key-2026',
        expiresIn: '1h',
      }),
      this.jwtService.signAsync(payload, {
        secret: process.env.JWT_REFRESH_SECRET || 'mala-super-secure-refresh-key-2026',
        expiresIn: '30d',
      }),
    ]);

    return {
      accessToken,
      refreshToken,
      expiresIn: 3600,
    };
  }

  private async updateRefreshToken(userId: string, refreshToken: string) {
    const salt = await bcrypt.genSalt(10);
    const hashed = await bcrypt.hash(refreshToken, salt);
    await this.prisma.user.update({
      where: { id: userId },
      data: { refreshToken: hashed },
    });
  }
}

