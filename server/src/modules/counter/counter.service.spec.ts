import { Test, TestingModule } from '@nestjs/testing';
import { CounterService } from './counter.service';
import { PrismaService } from '../../prisma/prisma.service';

describe('CounterService (Digital Mala Counter)', () => {
  let service: CounterService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      practiceStatistics: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        upsert: jest.fn(),
      },
      malaPracticeSession: {
        create: jest.fn(),
        findMany: jest.fn(),
      },
      achievement: {
        findUnique: jest.fn(),
      },
      userAchievement: {
        upsert: jest.fn(),
      },
      $transaction: jest.fn().mockImplementation(async (callback) => {
        return callback(prisma);
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CounterService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<CounterService>(CounterService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('Session Recording & Daily Calculation', () => {
    it('should record a 108 session and update lifetime & daily count', async () => {
      const existingStats = {
        userId: 'user-1',
        currentDailyCount: 0,
        lifetimeCount: 200,
        currentStreakDays: 5,
        longestStreakDays: 10,
        lastPracticeDate: new Date(),
        totalSessions: 2,
      };

      prisma.practiceStatistics.findUnique.mockResolvedValue(existingStats);
      prisma.malaPracticeSession.create.mockResolvedValue({
        id: 'sess-1',
        beadCount: 108,
        targetCount: 108,
        completedTarget: true,
      });

      prisma.practiceStatistics.upsert.mockResolvedValue({
        ...existingStats,
        currentDailyCount: 108,
        lifetimeCount: 308,
        totalSessions: 3,
      });

      const result = await service.recordSession('user-1', {
        beadCount: 108,
        targetCount: 108,
        durationSeconds: 900,
        completedTarget: true,
      });

      expect(result.statistics.dailyCount).toBe(108);
      expect(result.statistics.lifetimeCount).toBe(308);
      expect(prisma.malaPracticeSession.create).toHaveBeenCalled();
    });

    it('should maintain practice statistics independent of wallet balance', async () => {
      // Invariant rule from specs: personal count does not automatically alter wallet balance
      const stats = {
        userId: 'user-1',
        currentDailyCount: 21,
        lifetimeCount: 500,
        currentStreakDays: 3,
        longestStreakDays: 5,
      };
      prisma.practiceStatistics.findUnique.mockResolvedValue(stats);

      const res = await service.getStatistics('user-1');
      expect(res.lifetimeCount).toBe(500);
      expect(res.dailyCount).toBe(21);
      // Ensure no wallet calls occur in counter logic
      expect(prisma.wallet).toBeUndefined();
    });
  });

  describe('Mala Management & Accurate 108-Bead Counting Scenarios', () => {
    it('passes all 8 required add, remove, manual correction, persistence, and zero-guard scenarios', async () => {
      const testDate = '2026-12-12';
      let sessions: any[] = [];
      let wallet: any = {
        userId: 'user-test',
        balance: 0,
        totalEarned: 0,
        pockets: {
          divya_mahamala: 0,
          jackpot: 0,
          ram_ram: 0,
          extra: 0,
          bonus: 0,
          daily_sankalp: 0,
          daily_21: 0,
        },
      };
      let stats: any = {
        userId: 'user-test',
        currentDailyCount: 0,
        lifetimeCount: 0,
        currentStreakDays: 0,
        longestStreakDays: 0,
        totalSessions: 0,
        lastPracticeDate: new Date(`${testDate}T12:00:00Z`),
      };
      let idSeq = 1;

      prisma.malaPracticeSession = {
        create: jest.fn(async ({ data }: any) => {
          const doc = { id: `sess-${idSeq++}`, ...data };
          sessions.push(doc);
          return doc;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          sessions.filter((s) => s.userId === where.userId),
        ),
        update: jest.fn(async ({ where, data }: any) => {
          const s = sessions.find((x) => x.id === where.id);
          if (s) Object.assign(s, data);
          return s;
        }),
        delete: jest.fn(async ({ where }: any) => {
          const idx = sessions.findIndex((x) => x.id === where.id);
          return idx >= 0 ? sessions.splice(idx, 1)[0] : null;
        }),
      };

      prisma.wallet = {
        findUnique: jest.fn(async () => ({ ...wallet, pockets: { ...wallet.pockets } })),
        update: jest.fn(async ({ data }: any) => {
          if (typeof data.balance === 'number') wallet.balance = data.balance;
          else if (data.balance?.increment) wallet.balance += data.balance.increment;
          if (typeof data.totalEarned === 'number') wallet.totalEarned = data.totalEarned;
          else if (data.totalEarned?.increment) wallet.totalEarned += data.totalEarned.increment;
          if (data.pocketCredit) {
            const { pocket, amount } = data.pocketCredit;
            wallet.pockets[pocket] = (wallet.pockets[pocket] || 0) + amount;
          }
          if (data.pockets) wallet.pockets = { ...wallet.pockets, ...data.pockets };
          return { ...wallet, pockets: { ...wallet.pockets } };
        }),
      };

      prisma.practiceStatistics = {
        findUnique: jest.fn(async () => ({ ...stats })),
        create: jest.fn(async ({ data }: any) => {
          stats = { ...data };
          return stats;
        }),
        update: jest.fn(async ({ data }: any) => {
          stats = { ...stats, ...data };
          return stats;
        }),
        upsert: jest.fn(async ({ create, update }: any) => {
          stats = {
            ...stats,
            ...create,
            currentDailyCount: update.currentDailyCount ?? stats.currentDailyCount,
            lifetimeCount: update.lifetimeCount ?? stats.lifetimeCount,
            totalSessions: update.totalSessions?.increment
              ? stats.totalSessions + update.totalSessions.increment
              : stats.totalSessions,
          };
          return { ...stats };
        }),
      };

      // Scenario 8 (first while count is 0): Removing when count is 0 must reject and never go negative
      await expect(
        service.removeMalaForDate('user-test', { date: testDate, malas: 1 }),
      ).rejects.toThrow();

      // Scenario 1: Add 1 Mala -> Total = 1, Beads = 108
      await service.logMalaForDate('user-test', { date: testDate, malas: 1, malaType: 'daily_sankalp' });
      let cal = await service.getCalendarData('user-test', '2026-12');
      expect(cal.days[testDate].totalMalas).toBe(1);
      expect(cal.days[testDate].totalBeads).toBe(108);

      // Scenario 2: Add 20 more Mala -> Total = 21, Beads = 2,268
      await service.logMalaForDate('user-test', { date: testDate, malas: 20, malaType: 'daily_sankalp' });
      cal = await service.getCalendarData('user-test', '2026-12');
      expect(cal.days[testDate].totalMalas).toBe(21);
      expect(cal.days[testDate].totalBeads).toBe(2268);

      // Scenario 3: Add 35 more Mala -> Total = 56, Beads = 6,048
      await service.logMalaForDate('user-test', { date: testDate, malas: 35, malaType: 'daily_sankalp' });
      cal = await service.getCalendarData('user-test', '2026-12');
      expect(cal.days[testDate].totalMalas).toBe(56);
      expect(cal.days[testDate].totalBeads).toBe(6048);

      // Scenario 4: Remove 1 Mala -> Total = 55, Beads = 5,940
      const rem1 = await service.removeMalaForDate('user-test', { date: testDate, malas: 1 });
      expect(rem1.totalMalas).toBe(55);
      expect(rem1.totalBeads).toBe(5940);

      // Scenario 5: Remove 5 Mala -> Total = 50, Beads = 5,400
      const rem5 = await service.removeMalaForDate('user-test', { date: testDate, malas: 5 });
      expect(rem5.totalMalas).toBe(50);
      expect(rem5.totalBeads).toBe(5400);

      // Scenario 6: Manually correct 50 Mala to 21 Mala -> Total = 21, Beads = 2,268
      const corr = await service.setMalaCountForDate('user-test', { date: testDate, totalMalas: 21 });
      expect(corr.totalMalas).toBe(21);
      expect(corr.totalBeads).toBe(2268);

      // Scenario 7: Refresh / re-read calendar -> Counts remain unchanged
      cal = await service.getCalendarData('user-test', '2026-12');
      expect(cal.days[testDate].totalMalas).toBe(21);
      expect(cal.days[testDate].totalBeads).toBe(2268);
      expect(wallet.balance).toBe(21);

      // Scenario 8 (after correcting to 0): No negative count allowed
      const zeroed = await service.setMalaCountForDate('user-test', { date: testDate, totalMalas: 0 });
      expect(zeroed.totalMalas).toBe(0);
      expect(zeroed.totalBeads).toBe(0);
      await expect(
        service.removeMalaForDate('user-test', { date: testDate, malas: 1 }),
      ).rejects.toThrow();
      expect(wallet.balance).toBe(0);
    });
  });
});

