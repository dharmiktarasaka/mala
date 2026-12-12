import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RecordSessionDto, LogDateDto, RemoveMalaDto, SetMalaCountDto, UpdateSessionDto } from './dto/counter.dto';

export const STANDARD_BEADS_PER_MALA = 108;

@Injectable()
export class CounterService {
  constructor(private prisma: PrismaService) {}

  private computeSessionMalas(s: any): number {
    const validSystems = [21, 56, 108];
    if (s.beadsPerMala && validSystems.includes(s.beadsPerMala)) {
      return Math.floor(s.beadCount / s.beadsPerMala) || (s.completedTarget ? 1 : 0);
    }
    if (s.beadCount % 108 === 0) return Math.floor(s.beadCount / 108);
    if (s.beadCount % 56 === 0) return Math.floor(s.beadCount / 56);
    if (s.beadCount % 21 === 0) return Math.floor(s.beadCount / 21);
    return Math.floor(s.beadCount / STANDARD_BEADS_PER_MALA) || (s.completedTarget ? 1 : 0);
  }

  async getStatistics(userId: string) {
    let stats = await this.prisma.practiceStatistics.findUnique({
      where: { userId },
    });

    if (!stats) {
      stats = await this.prisma.practiceStatistics.create({
        data: {
          userId,
          currentDailyCount: 0,
          lifetimeCount: 0,
          currentStreakDays: 0,
          longestStreakDays: 0,
        },
      });
    }

    // Check if daily count needs rollover
    const now = new Date();
    if (stats.lastPracticeDate) {
      const isSameDay =
        now.getFullYear() === stats.lastPracticeDate.getFullYear() &&
        now.getMonth() === stats.lastPracticeDate.getMonth() &&
        now.getDate() === stats.lastPracticeDate.getDate();

      if (!isSameDay) {
        // Rollover daily count
        stats = await this.prisma.practiceStatistics.update({
          where: { userId },
          data: { currentDailyCount: 0 },
        });
      }
    }

    return {
      dailyCount: stats.currentDailyCount,
      lifetimeCount: stats.lifetimeCount,
      currentStreakDays: stats.currentStreakDays,
      longestStreakDays: stats.longestStreakDays,
      totalSessions: stats.totalSessions,
      lastPracticeDate: stats.lastPracticeDate,
    };
  }

  async recordSession(userId: string, dto: RecordSessionDto) {
    return this.prisma.$transaction(async (tx) => {
      // Determine date of session
      let sessionDate = new Date();
      if (dto.sessionDate) {
        const parsed = new Date(dto.sessionDate.includes('T') ? dto.sessionDate : `${dto.sessionDate}T12:00:00Z`);
        if (!isNaN(parsed.getTime())) {
          sessionDate = parsed;
        }
      }

      const chosenType = dto.malaType || 'daily_sankalp';
      const validSystems = [21, 56, 108];
      const systemBeads =
        dto.beadsPerMala && validSystems.includes(dto.beadsPerMala)
          ? dto.beadsPerMala
          : dto.targetCount && validSystems.includes(dto.targetCount)
          ? dto.targetCount
          : 108;

      // 1. Create practice session record
      const session = await (tx.malaPracticeSession.create as any)({
        data: {
          userId,
          beadCount: dto.beadCount,
          targetCount: dto.targetCount,
          beadsPerMala: systemBeads,
          durationSeconds: dto.durationSeconds,
          completedTarget: dto.completedTarget,
          soundEnabled: dto.soundEnabled ?? true,
          vibrationEnabled: dto.vibrationEnabled ?? true,
          malaType: chosenType,
          note: dto.note,
          startedAt: sessionDate,
          completedAt: sessionDate,
        },
      });

      // 2. Fetch current statistics
      let stats = await tx.practiceStatistics.findUnique({
        where: { userId },
      });

      const now = new Date();
      const isToday =
        now.getFullYear() === sessionDate.getFullYear() &&
        now.getMonth() === sessionDate.getMonth() &&
        now.getDate() === sessionDate.getDate();

      let newStreak = stats?.currentStreakDays || (isToday ? 1 : 0);
      let newDaily = stats?.currentDailyCount || 0;

      if (isToday) {
        newDaily += dto.beadCount;
        if (stats?.lastPracticeDate) {
          const last = new Date(stats.lastPracticeDate);
          const diffMs = now.getTime() - last.getTime();
          const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

          const isSameDay =
            now.getFullYear() === last.getFullYear() &&
            now.getMonth() === last.getMonth() &&
            now.getDate() === last.getDate();

          if (!isSameDay) {
            if (diffDays === 1) {
              newStreak += 1;
            } else if (diffDays > 1) {
              newStreak = 1; // streak reset
            }
            newDaily = dto.beadCount; // reset daily count for new day
          }
        } else {
          newStreak = 1;
        }
      }

      const newLifetime = (stats?.lifetimeCount || 0) + dto.beadCount;
      const longestStreak = Math.max(stats?.longestStreakDays || 0, newStreak);

      const updatedStats = await tx.practiceStatistics.upsert({
        where: { userId },
        create: {
          userId,
          currentDailyCount: newDaily,
          lifetimeCount: newLifetime,
          currentStreakDays: newStreak,
          longestStreakDays: longestStreak,
          lastPracticeDate: isToday ? now : stats?.lastPracticeDate || now,
          totalSessions: 1,
        },
        update: {
          currentDailyCount: newDaily,
          lifetimeCount: newLifetime,
          currentStreakDays: newStreak,
          longestStreakDays: longestStreak,
          lastPracticeDate: isToday ? now : stats?.lastPracticeDate || now,
          totalSessions: { increment: 1 },
        },
      });

      // 3. Trigger achievement evaluations
      await this.evaluatePracticeAchievements(tx, userId, updatedStats.lifetimeCount, newStreak);

      // 4. Credit earned Mala to devotee wallet (supports 3-system option: 21, 56, or 108 beads per Mala)
      const earnedMala = Math.floor(dto.beadCount / systemBeads) || (dto.completedTarget ? 1 : 0);
      let walletResult: any = null;
      if (earnedMala > 0) {
        try {
          walletResult = await (tx.wallet.update as any)({
            where: { userId },
            data: {
              balance: { increment: earnedMala },
              totalEarned: { increment: earnedMala },
              pocketCredit: {
                pocket: chosenType,
                amount: earnedMala,
              },
            } as any,
          });
        } catch {}
      }

      return {
        session,
        earnedMala,
        pocketCredited: chosenType,
        walletBalance: walletResult?.balance,
        pockets: walletResult?.pockets,
        sessionDate: sessionDate.toISOString().slice(0, 10),
        statistics: {
          dailyCount: updatedStats.currentDailyCount,
          lifetimeCount: updatedStats.lifetimeCount,
          currentStreakDays: updatedStats.currentStreakDays,
          longestStreakDays: updatedStats.longestStreakDays,
        },
      };
    });
  }

  async getSessionHistory(userId: string, limit = 50) {
    return this.prisma.malaPracticeSession.findMany({
      where: { userId },
      orderBy: { startedAt: 'desc' },
      take: limit,
    });
  }

  async getCalendarData(userId: string, yearMonth?: string) {
    const targetMonth = yearMonth || new Date().toISOString().slice(0, 7);
    const sessions = await this.prisma.malaPracticeSession.findMany({
      where: { userId },
      orderBy: { startedAt: 'desc' },
    });

    const days: Record<
      string,
      {
        date: string;
        totalBeads: number;
        totalMalas: number;
        sessionsCount: number;
        pockets: Record<string, number>;
        sessions: any[];
      }
    > = {};

    let totalMalasInMonth = 0;
    let totalBeadsInMonth = 0;

    for (const s of (sessions as any[])) {
      const sDate = new Date(s.completedAt || s.startedAt);
      if (isNaN(sDate.getTime())) continue;
      const dateKey = sDate.toISOString().slice(0, 10); // "YYYY-MM-DD"
      const monthKey = dateKey.slice(0, 7); // "YYYY-MM"

      if (monthKey === targetMonth) {
        const malas = this.computeSessionMalas(s);
        totalMalasInMonth += malas;
        totalBeadsInMonth += s.beadCount;

        if (!days[dateKey]) {
          days[dateKey] = {
            date: dateKey,
            totalBeads: 0,
            totalMalas: 0,
            sessionsCount: 0,
            pockets: {
              divya_mahamala: 0,
              jackpot: 0,
              ram_ram: 0,
              extra: 0,
              bonus: 0,
              daily_sankalp: 0,
              daily_21: 0,
            },
            sessions: [],
          };
        }

        days[dateKey].totalBeads += s.beadCount;
        days[dateKey].totalMalas += malas;
        days[dateKey].sessionsCount += 1;
        const pkt = s.malaType || 'daily_sankalp';
        if (days[dateKey].pockets[pkt] !== undefined) {
          days[dateKey].pockets[pkt] += malas;
        }
        days[dateKey].sessions.push({
          id: s.id,
          beadCount: s.beadCount,
          targetCount: s.targetCount,
          durationSeconds: s.durationSeconds,
          completedTarget: s.completedTarget,
          beadsPerMala: s.beadsPerMala,
          malas,
          malaType: pkt,
          note: s.note,
          time: sDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          completedAt: sDate,
        });
      }
    }

    return {
      month: targetMonth,
      totalMalasInMonth,
      totalBeadsInMonth,
      activeDaysInMonth: Object.keys(days).length,
      days,
    };
  }

  async logMalaForDate(userId: string, dto: LogDateDto) {
    const validSystems = [21, 56, 108];
    const systemBeads =
      dto.beadsPerMala && validSystems.includes(dto.beadsPerMala)
        ? dto.beadsPerMala
        : 108;
    const malas = dto.malas || (dto.beads ? Math.floor(dto.beads / systemBeads) : 1);
    const beadCount = dto.beads || malas * systemBeads;
    const chosenType = dto.malaType || 'daily_sankalp';
    const targetDate = new Date(`${dto.date}T12:00:00Z`);

    return this.recordSession(userId, {
      beadCount,
      targetCount: beadCount,
      beadsPerMala: systemBeads,
      durationSeconds: malas * 600,
      completedTarget: true,
      malaType: chosenType,
      sessionDate: targetDate.toISOString(),
      note: dto.note,
      soundEnabled: true,
      vibrationEnabled: true,
    });
  }

  async removeMalaForDate(userId: string, dto: RemoveMalaDto) {
    if (!dto.malas || dto.malas < 1) {
      throw new BadRequestException('Please specify at least 1 Mala to remove.');
    }

    const sessions: any[] = await this.prisma.malaPracticeSession.findMany({
      where: { userId },
      orderBy: { startedAt: 'desc' },
    });

    const dateSessions = sessions.filter((s) => {
      const sDate = new Date(s.completedAt || s.startedAt);
      if (isNaN(sDate.getTime())) return false;
      return sDate.toISOString().slice(0, 10) === dto.date;
    });

    const currentTotalMalas = dateSessions.reduce(
      (sum, s) => sum + this.computeSessionMalas(s),
      0,
    );

    if (currentTotalMalas <= 0) {
      throw new BadRequestException('Cannot remove Mala: count is already 0.');
    }

    let remainingToRemove = Math.min(dto.malas, currentTotalMalas);
    const actualRemoved = remainingToRemove;
    let removedBeads = 0;

    // Prioritize matching malaType if specified, otherwise latest sessions first
    const orderedSessions = dto.malaType
      ? [
          ...dateSessions.filter((s) => (s.malaType || 'daily_sankalp') === dto.malaType),
          ...dateSessions.filter((s) => (s.malaType || 'daily_sankalp') !== dto.malaType),
        ]
      : dateSessions;

    const pocketDebits: Record<string, number> = {};

    for (const s of orderedSessions) {
      if (remainingToRemove <= 0) break;
      const sessionMalas = this.computeSessionMalas(s);
      if (sessionMalas <= 0) continue;

      const pkt = s.malaType || 'daily_sankalp';
      const perMala =
        s.beadsPerMala && [21, 56, 108].includes(s.beadsPerMala)
          ? s.beadsPerMala
          : s.beadCount % 108 === 0
          ? 108
          : s.beadCount % 56 === 0
          ? 56
          : s.beadCount % 21 === 0
          ? 21
          : STANDARD_BEADS_PER_MALA;

      if (sessionMalas <= remainingToRemove) {
        // Delete entire session
        await (this.prisma.malaPracticeSession as any).delete({ where: { id: s.id } });
        remainingToRemove -= sessionMalas;
        removedBeads += s.beadCount;
        pocketDebits[pkt] = (pocketDebits[pkt] || 0) + sessionMalas;
      } else {
        // Partially reduce session
        const newSessionMalas = sessionMalas - remainingToRemove;
        const newBeadCount = newSessionMalas * perMala;
        const diffBeads = Math.max(0, s.beadCount - newBeadCount);
        await (this.prisma.malaPracticeSession as any).update({
          where: { id: s.id },
          data: {
            beadCount: newBeadCount,
            targetCount: newBeadCount,
          },
        });
        removedBeads += diffBeads;
        pocketDebits[pkt] = (pocketDebits[pkt] || 0) + remainingToRemove;
        remainingToRemove = 0;
      }
    }

    // Safely debit wallet (never below 0)
    let walletResult: any = null;
    try {
      const currentWallet: any = await this.prisma.wallet.findUnique({ where: { userId } });
      if (currentWallet) {
        const newBalance = Math.max(0, (currentWallet.balance || 0) - actualRemoved);
        const newTotalEarned = Math.max(0, (currentWallet.totalEarned || 0) - actualRemoved);
        const newPockets = { ...(currentWallet.pockets || {}) };
        for (const [pkt, amt] of Object.entries(pocketDebits)) {
          newPockets[pkt] = Math.max(0, (newPockets[pkt] || 0) - amt);
        }
        walletResult = await (this.prisma.wallet.update as any)({
          where: { userId },
          data: {
            balance: newBalance,
            totalEarned: newTotalEarned,
            pockets: newPockets,
          },
        });
      }
    } catch {}

    // Safely update practice statistics (never below 0)
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const isToday = dto.date === todayKey;
    let statsResult: any = null;
    try {
      const existingStats = await this.prisma.practiceStatistics.findUnique({ where: { userId } });
      if (existingStats) {
        const newDaily = isToday
          ? Math.max(0, (existingStats.currentDailyCount || 0) - removedBeads)
          : existingStats.currentDailyCount || 0;
        const newLifetime = Math.max(0, (existingStats.lifetimeCount || 0) - removedBeads);
        statsResult = await this.prisma.practiceStatistics.upsert({
          where: { userId },
          create: {
            userId,
            currentDailyCount: newDaily,
            lifetimeCount: newLifetime,
            currentStreakDays: existingStats.currentStreakDays || 0,
            longestStreakDays: existingStats.longestStreakDays || 0,
            totalSessions: Math.max(0, existingStats.totalSessions || 0),
          },
          update: {
            currentDailyCount: newDaily,
            lifetimeCount: newLifetime,
            currentStreakDays: existingStats.currentStreakDays || 0,
            longestStreakDays: existingStats.longestStreakDays || 0,
          },
        });
      }
    } catch {}

    const newTotalMalas = Math.max(0, currentTotalMalas - actualRemoved);
    return {
      date: dto.date,
      removedMalas: actualRemoved,
      totalMalas: newTotalMalas,
      totalBeads: newTotalMalas * STANDARD_BEADS_PER_MALA,
      walletBalance: walletResult?.balance,
      pockets: walletResult?.pockets,
      statistics: statsResult
        ? {
            dailyCount: statsResult.currentDailyCount,
            lifetimeCount: statsResult.lifetimeCount,
            currentStreakDays: statsResult.currentStreakDays,
            longestStreakDays: statsResult.longestStreakDays,
          }
        : undefined,
    };
  }

  async setMalaCountForDate(userId: string, dto: SetMalaCountDto) {
    if (typeof dto.totalMalas !== 'number' || isNaN(dto.totalMalas) || dto.totalMalas < 0) {
      throw new BadRequestException('Corrected Mala count must be 0 or greater.');
    }

    const targetMalas = Math.floor(dto.totalMalas);
    const sessions: any[] = await this.prisma.malaPracticeSession.findMany({
      where: { userId },
      orderBy: { startedAt: 'desc' },
    });

    const dateSessions = sessions.filter((s) => {
      const sDate = new Date(s.completedAt || s.startedAt);
      if (isNaN(sDate.getTime())) return false;
      return sDate.toISOString().slice(0, 10) === dto.date;
    });

    const currentTotalMalas = dateSessions.reduce(
      (sum, s) => sum + this.computeSessionMalas(s),
      0,
    );
    const diff = targetMalas - currentTotalMalas;

    if (diff === 0) {
      const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
      const stats = await this.getStatistics(userId);
      return {
        date: dto.date,
        previousMalas: currentTotalMalas,
        totalMalas: targetMalas,
        totalBeads: targetMalas * STANDARD_BEADS_PER_MALA,
        diff: 0,
        walletBalance: wallet?.balance,
        pockets: (wallet as any)?.pockets,
        statistics: stats,
      };
    }

    if (diff > 0) {
      const addRes = await this.logMalaForDate(userId, {
        date: dto.date,
        malas: diff,
        beads: diff * STANDARD_BEADS_PER_MALA,
        beadsPerMala: STANDARD_BEADS_PER_MALA,
        malaType: dto.malaType || 'daily_sankalp',
        note: dto.note || 'Manual count adjustment',
      });
      return {
        date: dto.date,
        previousMalas: currentTotalMalas,
        totalMalas: targetMalas,
        totalBeads: targetMalas * STANDARD_BEADS_PER_MALA,
        diff,
        walletBalance: addRes?.walletBalance,
        pockets: addRes?.pockets,
        statistics: addRes?.statistics,
      };
    } else {
      const removeRes = await this.removeMalaForDate(userId, {
        date: dto.date,
        malas: Math.abs(diff),
        malaType: dto.malaType,
        note: dto.note || 'Manual count adjustment',
      });
      return {
        date: dto.date,
        previousMalas: currentTotalMalas,
        totalMalas: removeRes.totalMalas,
        totalBeads: removeRes.totalBeads,
        diff,
        walletBalance: removeRes.walletBalance,
        pockets: removeRes.pockets,
        statistics: removeRes.statistics,
      };
    }
  }

  async updateSession(userId: string, sessionId: string, dto: UpdateSessionDto) {
    if (typeof dto.malas !== 'number' || isNaN(dto.malas) || dto.malas < 0) {
      throw new BadRequestException('Mala count must be 0 or greater.');
    }

    const userSessions: any[] = await this.prisma.malaPracticeSession.findMany({
      where: { userId },
    });
    const session = userSessions.find((s) => s.id === sessionId);
    if (!session) {
      throw new NotFoundException('Mala session not found.');
    }

    const oldMalas = this.computeSessionMalas(session);
    const oldBeads = session.beadCount || 0;
    const oldPocket = session.malaType || 'daily_sankalp';
    const validSystems = [21, 56, 108];
    const perMala =
      dto.beadsPerMala && validSystems.includes(dto.beadsPerMala)
        ? dto.beadsPerMala
        : session.beadsPerMala && validSystems.includes(session.beadsPerMala)
        ? session.beadsPerMala
        : session.beadCount % 108 === 0
        ? 108
        : session.beadCount % 56 === 0
        ? 56
        : session.beadCount % 21 === 0
        ? 21
        : STANDARD_BEADS_PER_MALA;

    const newMalas = Math.floor(dto.malas);
    const newPocket = dto.malaType || oldPocket;
    const newBeads = newMalas * perMala;
    const malaDiff = newMalas - oldMalas;
    const beadDiff = newBeads - oldBeads;

    let updatedSession: any = null;
    if (newMalas === 0) {
      await (this.prisma.malaPracticeSession as any).delete({ where: { id: sessionId } });
    } else {
      updatedSession = await (this.prisma.malaPracticeSession as any).update({
        where: { id: sessionId },
        data: {
          beadCount: newBeads,
          targetCount: newBeads,
          beadsPerMala: perMala,
          malaType: newPocket,
          ...(dto.note !== undefined ? { note: dto.note.trim() || undefined } : {}),
        },
      });
    }

    // Update wallet safely (never negative)
    let walletResult: any = null;
    try {
      const currentWallet: any = await this.prisma.wallet.findUnique({ where: { userId } });
      if (currentWallet) {
        const newBalance = Math.max(0, (currentWallet.balance || 0) + malaDiff);
        const newTotalEarned = Math.max(0, (currentWallet.totalEarned || 0) + malaDiff);
        const newPockets = { ...(currentWallet.pockets || {}) };
        if (newPocket === oldPocket) {
          newPockets[oldPocket] = Math.max(0, (newPockets[oldPocket] || 0) + malaDiff);
        } else {
          newPockets[oldPocket] = Math.max(0, (newPockets[oldPocket] || 0) - oldMalas);
          newPockets[newPocket] = Math.max(0, (newPockets[newPocket] || 0) + newMalas);
        }
        walletResult = await (this.prisma.wallet.update as any)({
          where: { userId },
          data: {
            balance: newBalance,
            totalEarned: newTotalEarned,
            pockets: newPockets,
          },
        });
      }
    } catch {}

    // Update practice statistics safely (never negative)
    const sDate = new Date(session.completedAt || session.startedAt);
    const now = new Date();
    const isToday =
      !isNaN(sDate.getTime()) &&
      sDate.getFullYear() === now.getFullYear() &&
      sDate.getMonth() === now.getMonth() &&
      sDate.getDate() === now.getDate();

    let statsResult: any = null;
    try {
      const existingStats = await this.prisma.practiceStatistics.findUnique({ where: { userId } });
      if (existingStats) {
        const newDaily = isToday
          ? Math.max(0, (existingStats.currentDailyCount || 0) + beadDiff)
          : existingStats.currentDailyCount || 0;
        const newLifetime = Math.max(0, (existingStats.lifetimeCount || 0) + beadDiff);
        statsResult = await this.prisma.practiceStatistics.upsert({
          where: { userId },
          create: {
            userId,
            currentDailyCount: newDaily,
            lifetimeCount: newLifetime,
            currentStreakDays: existingStats.currentStreakDays || 0,
            longestStreakDays: existingStats.longestStreakDays || 0,
            totalSessions: Math.max(0, existingStats.totalSessions || 0),
          },
          update: {
            currentDailyCount: newDaily,
            lifetimeCount: newLifetime,
            currentStreakDays: existingStats.currentStreakDays || 0,
            longestStreakDays: existingStats.longestStreakDays || 0,
          },
        });
      }
    } catch {}

    return {
      deleted: newMalas === 0,
      session: updatedSession,
      previousMalas: oldMalas,
      totalMalas: newMalas,
      totalBeads: newBeads,
      beadsPerMala: perMala,
      walletBalance: walletResult?.balance,
      pockets: walletResult?.pockets,
      statistics: statsResult
        ? {
            dailyCount: statsResult.currentDailyCount,
            lifetimeCount: statsResult.lifetimeCount,
            currentStreakDays: statsResult.currentStreakDays,
            longestStreakDays: statsResult.longestStreakDays,
          }
        : undefined,
    };
  }

  async deleteSession(userId: string, sessionId: string) {
    return this.updateSession(userId, sessionId, { malas: 0 });
  }

  private async evaluatePracticeAchievements(
    tx: any,
    userId: string,
    lifetimeCount: number,
    streak: number,
  ) {
    const milestones = [
      { code: 'FIRST_MALA', target: 1, name: 'First Mala Step' },
      { code: 'MALA_108', target: 108, name: 'Sacred 108 Mala' },
      { code: 'MALA_1008', target: 1008, name: 'Grand 1,008 Devotee' },
      { code: 'MALA_10000', target: 10000, name: 'Divine 10,000 Milestone' },
    ];

    for (const m of milestones) {
      if (lifetimeCount >= m.target) {
        const ach = await tx.achievement.findUnique({ where: { code: m.code } });
        if (ach) {
          await tx.userAchievement.upsert({
            where: {
              userId_achievementId: {
                userId,
                achievementId: ach.id,
              },
            },
            create: {
              userId,
              achievementId: ach.id,
              progress: 100,
              isUnlocked: true,
              unlockedAt: new Date(),
            },
            update: {
              progress: 100,
              isUnlocked: true,
            },
          });
        }
      }
    }
  }
}

