import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  Modal,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../src/theme/colors';
import { Header } from '../../src/components/Header';
import { WalletBalanceCard } from '../../src/components/WalletBalanceCard';
import { TransactionItem } from '../../src/components/TransactionItem';
import { useAuthStore } from '../../src/store/authStore';
import { useThemeStore } from '../../src/store/themeStore';
import { useCounterStore } from '../../src/store/counterStore';
import { apiClient } from '../../src/api/client';
import { WalletDashboard } from '../../src/types';
import { MALA_POCKETS } from '../../src/constants/malaTypes';

export default function HomeDashboard() {
  const { user } = useAuthStore();
  const { mode, t } = useThemeStore();
  const theme = Colors[mode];

  const { dailyTotal, targetCount, streakDays, lifetimeTotal, setStatsFromServer } = useCounterStore();
  const [walletData, setWalletData] = useState<WalletDashboard | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [todayPockets, setTodayPockets] = useState<Record<string, number>>({});
  const [todayTotalMalas, setTodayTotalMalas] = useState(0);
  const [todaySessions, setTodaySessions] = useState(0);
  const [actionBusy, setActionBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [statusError, setStatusError] = useState('');
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editValue, setEditValue] = useState('0');

  const getTodayKey = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  };

  const handleQuickAddMala = async (amount = 1) => {
    if (actionBusy) return;
    setActionBusy(true);
    setStatusError('');
    try {
      const todayKey = getTodayKey();
      const res: any = await apiClient.post('/counter/log-date', {
        date: todayKey,
        malas: amount,
        beads: amount * 108,
        beadsPerMala: 108,
        malaType: 'daily_sankalp',
      });
      const payload = res?.data ?? res;
      if (payload?.walletBalance !== undefined) {
        useAuthStore.getState().updateWalletBalance(payload.walletBalance);
      }
      if (payload?.pockets) {
        useAuthStore.getState().updatePockets(payload.pockets);
      }
      if (payload?.statistics) {
        setStatsFromServer(payload.statistics);
      }
      await fetchDashboardData();
      setStatusMsg(`+${amount} Mala added!`);
      setTimeout(() => setStatusMsg(''), 3000);
    } catch (err: any) {
      setStatusError(err?.response?.data?.message || err?.message || 'Failed to add Mala.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleQuickRemoveMala = async (amount = 1) => {
    if (actionBusy) return;
    if (todayTotalMalas <= 0) {
      setShowRemoveConfirm(false);
      setStatusError('Count is already 0.');
      return;
    }
    setActionBusy(true);
    setStatusError('');
    try {
      const todayKey = getTodayKey();
      const res: any = await apiClient.post('/counter/remove-mala', {
        date: todayKey,
        malas: amount,
      });
      const payload = res?.data ?? res;
      if (payload?.walletBalance !== undefined) {
        useAuthStore.getState().updateWalletBalance(payload.walletBalance);
      }
      if (payload?.pockets) {
        useAuthStore.getState().updatePockets(payload.pockets);
      }
      if (payload?.statistics) {
        setStatsFromServer(payload.statistics);
      }
      setShowRemoveConfirm(false);
      await fetchDashboardData();
      setStatusMsg(`Removed ${amount} Mala.`);
      setTimeout(() => setStatusMsg(''), 3000);
    } catch (err: any) {
      setStatusError(err?.response?.data?.message || err?.message || 'Failed to remove Mala.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveEditedToday = async () => {
    if (actionBusy) return;
    const parsed = parseInt(editValue, 10);
    if (isNaN(parsed) || parsed < 0) {
      setStatusError('Please enter a valid number (0 or more).');
      return;
    }
    setActionBusy(true);
    setStatusError('');
    try {
      const todayKey = getTodayKey();
      const res: any = await apiClient.post('/counter/set-count', {
        date: todayKey,
        totalMalas: parsed,
        malaType: 'daily_sankalp',
      });
      const payload = res?.data ?? res;
      if (payload?.walletBalance !== undefined) {
        useAuthStore.getState().updateWalletBalance(payload.walletBalance);
      }
      if (payload?.pockets) {
        useAuthStore.getState().updatePockets(payload.pockets);
      }
      if (payload?.statistics) {
        setStatsFromServer(payload.statistics);
      }
      setShowEditModal(false);
      await fetchDashboardData();
      setStatusMsg(`Updated to ${parsed} Mala (${(parsed * 108).toLocaleString()} beads).`);
      setTimeout(() => setStatusMsg(''), 3500);
    } catch (err: any) {
      setStatusError(err?.response?.data?.message || err?.message || 'Failed to update count.');
    } finally {
      setActionBusy(false);
    }
  };

  const fetchDashboardData = async () => {
    try {
      // 1. Fetch wallet data
      const walletRes: any = await apiClient.get('/wallet/dashboard');
      if (walletRes.data) {
        setWalletData(walletRes.data);
        if (walletRes.data.balance !== undefined) {
          useAuthStore.getState().updateWalletBalance(walletRes.data.balance);
        }
        if (walletRes.data.pockets) {
          useAuthStore.getState().updatePockets(walletRes.data.pockets);
        }
      }

      // 2. Fetch practice counter statistics
      const statsRes: any = await apiClient.get('/counter/statistics');
      if (statsRes.data) {
        setStatsFromServer(statsRes.data);
      }

      // 3. Fetch today's pocket-wise mala breakdown
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const calRes: any = await apiClient.get(`/counter/calendar?month=${yyyy}-${mm}`);
      if (calRes.data?.days) {
        const todayKey = today.toISOString().slice(0, 10);
        const todayData = calRes.data.days[todayKey];
        if (todayData) {
          setTodayPockets(todayData.pockets || {});
          setTodayTotalMalas(todayData.totalMalas || 0);
          setTodaySessions(todayData.sessionsCount || 0);
        } else {
          setTodayPockets({});
          setTodayTotalMalas(0);
          setTodaySessions(0);
        }
      }
    } catch {
      // If server is starting up or in offline demo mode, keep local state
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchDashboardData();
    }, [])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchDashboardData();
    setRefreshing(false);
  };

  const todayTotalBeads = todayTotalMalas * 108;
  const progressPercent = Math.min(100, Math.round((todayTotalBeads / Math.max(targetCount, 1)) * 100));

  // Build the pocket rows from MALA_POCKETS filtered to only those with today's count > 0 OR show all
  const activePockets = MALA_POCKETS.filter((p) => (todayPockets[p.id] ?? 0) > 0);
  const hasAnySadhana = todayTotalMalas > 0;

  const getGreeting = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Suprabhat 🌅';
    if (h < 17) return 'Namaste 🙏';
    return 'Shubh Sandhya 🌙';
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <Header />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[Colors.primary]}
          />
        }
      >
        {/* Top Devotee Greeting */}
        <View style={styles.greetingSection}>
          <View>
            <Text style={[styles.greetingSub, { color: theme.textSecondary }]}>
              Namaste 🙏
            </Text>
            <Text style={[styles.greetingName, { color: theme.textPrimary }]}>
              {user?.displayName || 'Devotee Seeker'}
            </Text>
          </View>

          {/* Quick Shortcuts */}
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <TouchableOpacity
              onPress={() => router.push({ pathname: '/(tabs)/counter', params: { view: 'calendar' } } as any)}
              style={[styles.calendarBadge, { backgroundColor: '#FFF7ED', borderColor: '#FED7AA' }]}
              activeOpacity={0.8}
            >
              <Ionicons name="calendar-outline" size={15} color={Colors.primary} />
              <Text style={styles.calendarBadgeText}>Calendar</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.push('/(tabs)/counter')}
              style={styles.quickCountBadge}
              activeOpacity={0.8}
            >
              <Ionicons name="flower" size={16} color="#FFFFFF" />
              <Text style={styles.quickCountText}>Quick Count</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ═══════════ TODAY'S SADHANA HERO CARD ═══════════ */}
        <View style={[styles.sadhanaHeroCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {/* Header Row */}
          <View style={styles.sadhanaHeroHeader}>
            <View>
              <Text style={[styles.sadhanaHeroLabel, { color: theme.textSecondary }]}>
                🕉️  TODAY'S SADHANA
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 2 }}>
                <Text style={[styles.sadhanaHeroCount, { color: Colors.primary }]}>
                  {todayTotalMalas}
                </Text>
                <Text style={[styles.sadhanaHeroUnit, { color: theme.textSecondary }]}>Mala Completed</Text>
              </View>
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.textSecondary, marginTop: 2 }}>
                {todayTotalBeads.toLocaleString()} beads • 1 Mala = 108 beads
              </Text>
            </View>
            <View style={styles.sadhanaHeroRight}>
              <View style={[styles.sessionsBadge, { backgroundColor: '#FFF3E0' }]}>
                <Ionicons name="layers-outline" size={13} color={Colors.primary} />
                <Text style={styles.sessionsBadgeText}>{todaySessions} Sessions</Text>
              </View>
              <TouchableOpacity
                onPress={() => router.push('/(tabs)/counter')}
                style={styles.startBtn}
                activeOpacity={0.85}
              >
                <Ionicons name="add-circle" size={14} color="#fff" />
                <Text style={styles.startBtnText}>Count</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Quick Mala Management Controls */}
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
            <TouchableOpacity
              onPress={() => handleQuickAddMala(1)}
              disabled={actionBusy}
              style={{
                flex: 1,
                minWidth: 96,
                backgroundColor: Colors.primary,
                paddingVertical: 9,
                paddingHorizontal: 10,
                borderRadius: 10,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
              }}
              activeOpacity={0.85}
            >
              <Ionicons name="add-circle-outline" size={16} color="#FFFFFF" />
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>Add Mala</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setStatusError('');
                setShowRemoveConfirm(true);
              }}
              disabled={actionBusy || todayTotalMalas <= 0}
              style={{
                flex: 1,
                minWidth: 96,
                backgroundColor: '#FEF2F2',
                borderColor: '#FCA5A5',
                borderWidth: 1,
                paddingVertical: 9,
                paddingHorizontal: 10,
                borderRadius: 10,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                opacity: todayTotalMalas <= 0 ? 0.45 : 1,
              }}
              activeOpacity={0.85}
            >
              <Ionicons name="remove-circle-outline" size={16} color="#DC2626" />
              <Text style={{ color: '#DC2626', fontSize: 12, fontWeight: '800' }}>Remove Mala</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setStatusError('');
                setEditValue(String(todayTotalMalas));
                setShowEditModal(true);
              }}
              disabled={actionBusy}
              style={{
                flex: 1,
                minWidth: 90,
                backgroundColor: '#FFF7ED',
                borderColor: '#FED7AA',
                borderWidth: 1,
                paddingVertical: 9,
                paddingHorizontal: 10,
                borderRadius: 10,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
              }}
              activeOpacity={0.85}
            >
              <Ionicons name="create-outline" size={16} color={Colors.primary} />
              <Text style={{ color: Colors.primary, fontSize: 12, fontWeight: '800' }}>Edit Count</Text>
            </TouchableOpacity>
          </View>

          {statusMsg ? (
            <View style={{ backgroundColor: '#ECFDF5', borderColor: '#6EE7B7', borderWidth: 1, borderRadius: 10, padding: 8, marginBottom: 10 }}>
              <Text style={{ color: '#065F46', fontSize: 12, fontWeight: '700', textAlign: 'center' }}>{statusMsg}</Text>
            </View>
          ) : null}
          {statusError ? (
            <View style={{ backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', borderWidth: 1, borderRadius: 10, padding: 8, marginBottom: 10 }}>
              <Text style={{ color: '#991B1B', fontSize: 12, fontWeight: '700', textAlign: 'center' }}>{statusError}</Text>
            </View>
          ) : null}

          {/* Progress Bar */}
          <View style={styles.heroProgressTrack}>
            <View
              style={[
                styles.heroProgressBar,
                { width: `${progressPercent}%` },
              ]}
            />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
            <Text style={[styles.progressHint, { color: theme.textSecondary }]}>
              {progressPercent}% of target
            </Text>
            <Text style={[styles.progressHint, { color: theme.textSecondary }]}>
              Target: {Math.max(1, Math.round(targetCount / 108))} Mala ({targetCount.toLocaleString()} beads)
            </Text>
          </View>

          {/* ─── Pocket-wise Mala Breakdown Grid ─── */}
          <View style={styles.pocketDivider} />
          <Text style={[styles.pocketGridTitle, { color: theme.textSecondary }]}>
            MALA BY POCKET
          </Text>
          <View style={styles.pocketGrid}>
            {MALA_POCKETS.map((pocket) => {
              const count = todayPockets[pocket.id] ?? 0;
              const isActive = count > 0;
              return (
                <View
                  key={pocket.id}
                  style={[
                    styles.pocketGridItem,
                    {
                      backgroundColor: isActive ? pocket.bgLight : (mode === 'dark' ? '#2a2a2a' : '#F9F9F9'),
                      borderColor: isActive ? pocket.borderColor : (mode === 'dark' ? '#333' : '#EEEEEE'),
                    },
                  ]}
                >
                  {/* Colored accent dot */}
                  <View style={[styles.pocketDot, { backgroundColor: pocket.color }]} />
                  <Text style={styles.pocketEmoji}>{pocket.symbol}</Text>
                  <Text
                    style={[
                      styles.pocketGridCount,
                      { color: isActive ? pocket.color : theme.textMuted },
                    ]}
                    numberOfLines={1}
                  >
                    {count}
                  </Text>
                  <Text
                    style={[styles.pocketGridName, { color: isActive ? theme.textPrimary : theme.textMuted }]}
                    numberOfLines={2}
                  >
                    {pocket.title}
                  </Text>
                  <Text style={[styles.pocketGridHindi, { color: isActive ? pocket.color : theme.textMuted }]}>
                    {pocket.hindiTitle}
                  </Text>
                  {isActive && (
                    <View style={[styles.pocketActivePill, { backgroundColor: pocket.color }]}>
                      <Text style={styles.pocketActivePillText}>Active</Text>
                    </View>
                  )}
                </View>
              );
            })}
          </View>

          {/* Empty state CTA */}
          {!hasAnySadhana && (
            <View style={styles.emptyMalaBox}>
              <Text style={{ fontSize: 32 }}>🌸</Text>
              <Text style={[styles.emptyMalaText, { color: theme.textSecondary }]}>
                No Mala counted today yet.
              </Text>
              <TouchableOpacity
                onPress={() => router.push('/(tabs)/counter')}
                style={styles.emptyMalaBtn}
                activeOpacity={0.85}
              >
                <Text style={styles.emptyMalaBtnText}>Start Sadhana Now</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Daily Mala Progress Card (compact streak row) */}
        <View style={[styles.statsRow]}>
          <View style={[styles.statBox, { backgroundColor: '#FFF7ED', borderColor: '#FED7AA' }]}>
            <Ionicons name="flame" size={20} color={Colors.primary} />
            <Text style={[styles.statBoxValue, { color: Colors.primary }]}>{useCounterStore.getState().streakDays}d</Text>
            <Text style={[styles.statBoxLabel, { color: '#D96200' }]}>Streak</Text>
          </View>
          <View style={[styles.statBox, { backgroundColor: '#F0FDF4', borderColor: '#A7F3D0' }]}>
            <Ionicons name="infinite-outline" size={20} color="#10B981" />
            <Text style={[styles.statBoxValue, { color: '#10B981' }]}>{useCounterStore.getState().lifetimeTotal}</Text>
            <Text style={[styles.statBoxLabel, { color: '#059669' }]}>Lifetime</Text>
          </View>
          <View style={[styles.statBox, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}>
            <Ionicons name="today-outline" size={20} color="#3B82F6" />
            <Text style={[styles.statBoxValue, { color: '#3B82F6' }]}>{todaySessions}</Text>
            <Text style={[styles.statBoxLabel, { color: '#2563EB' }]}>Sessions</Text>
          </View>
          <View style={[styles.statBox, { backgroundColor: '#FDF4FF', borderColor: '#E9D5FF' }]}>
            <Ionicons name="sparkles" size={20} color="#8B5CF6" />
            <Text style={[styles.statBoxValue, { color: '#8B5CF6' }]}>{walletData?.balance ?? user?.walletBalance ?? 0}</Text>
            <Text style={[styles.statBoxLabel, { color: '#7C3AED' }]}>Wallet</Text>
          </View>
        </View>

        {/* Banking-Style Digital Mala Wallet Card */}
        <WalletBalanceCard
          balance={walletData?.balance ?? (user?.walletBalance || 0)}
          totalReceived={walletData?.totalReceived}
          totalSent={walletData?.totalSent}
          username={user?.username}
        />

        {/* Daily Spiritual Thought / Quote */}
        <View style={styles.quoteCard}>
          <View style={styles.quoteHeader}>
            <Ionicons name="sparkles" size={16} color={Colors.accentGold} />
            <Text style={styles.quoteTag}>{t('quotesHeading')}</Text>
          </View>
          <Text style={styles.quoteText}>
            "When the mind is engaged in the sacred repetition of the Divine Name, the heart fills with peace and wisdom."
          </Text>
          <Text style={styles.quoteAuthor}>— Shrimad Bhagavad Gita</Text>
        </View>

        {/* Quick Devotee Shortcuts Row */}
        <View style={styles.shortcutsRow}>
          <TouchableOpacity
            onPress={() => router.push('/friends/index' as any)}
            style={[styles.shortcutItem, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <View style={[styles.shortcutIconBg, { backgroundColor: '#FFF3E0' }]}>
              <Ionicons name="people-outline" size={22} color={Colors.primary} />
            </View>
            <Text style={[styles.shortcutLabel, { color: theme.textPrimary }]}>
              Friends
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/(tabs)/community')}
            style={[styles.shortcutItem, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <View style={[styles.shortcutIconBg, { backgroundColor: '#E8F5E9' }]}>
              <Ionicons name="newspaper-outline" size={22} color={Colors.success} />
            </View>
            <Text style={[styles.shortcutLabel, { color: theme.textPrimary }]}>
              Feed
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/chat' as any)}
            style={[styles.shortcutItem, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <View style={[styles.shortcutIconBg, { backgroundColor: '#EDE7F6' }]}>
              <Ionicons name="chatbubbles-outline" size={22} color="#7E57C2" />
            </View>
            <Text style={[styles.shortcutLabel, { color: theme.textPrimary }]}>
              Satsang Chat
            </Text>
          </TouchableOpacity>

          {user?.role === 'ADMIN' || user?.role === 'SUPERADMIN' ? (
            <TouchableOpacity
              onPress={() => router.push('/admin/index' as any)}
              style={[styles.shortcutItem, { backgroundColor: theme.surface, borderColor: Colors.accentGold }]}
            >
              <View style={[styles.shortcutIconBg, { backgroundColor: '#FFF8E1' }]}>
                <Ionicons name="shield-outline" size={22} color={Colors.accentGoldDark} />
              </View>
              <Text style={[styles.shortcutLabel, { color: Colors.accentGoldDark }]}>
                Admin
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={() => router.push('/subscription/index' as any)}
              style={[styles.shortcutItem, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <View style={[styles.shortcutIconBg, { backgroundColor: '#FFF8E1' }]}>
                <Ionicons name="star-outline" size={22} color={Colors.accentGold} />
              </View>
              <Text style={[styles.shortcutLabel, { color: theme.textPrimary }]}>
                Premium
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Recent Transactions Section */}
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            {t('transactionHistory')}
          </Text>
          <TouchableOpacity onPress={() => router.push('/(tabs)/wallet')}>
            <Text style={styles.seeAllText}>View Ledger</Text>
          </TouchableOpacity>
        </View>

        {walletData?.recentTransactions && walletData.recentTransactions.length > 0 ? (
          walletData.recentTransactions.slice(0, 4).map((tx) => (
            <TransactionItem key={tx.id} item={tx} />
          ))
        ) : (
          <View style={[styles.emptyBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Ionicons name="receipt-outline" size={32} color={theme.textMuted} />
            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
              No transfers yet. Share your first Mala offering!
            </Text>
          </View>
        )}
      </ScrollView>

      {/* Confirm Remove 1 Mala Modal */}
      <Modal visible={showRemoveConfirm} transparent animationType="fade">
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <View style={{ width: '100%', maxWidth: 360, backgroundColor: theme.surface, borderRadius: 18, padding: 20 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: theme.textPrimary, marginBottom: 8 }}>
              Remove 1 Mala?
            </Text>
            <Text style={{ fontSize: 13, color: theme.textSecondary, marginBottom: 16 }}>
              Your count will change from {todayTotalMalas} Mala to {Math.max(0, todayTotalMalas - 1)} Mala ({(Math.max(0, todayTotalMalas - 1) * 108).toLocaleString()} beads).
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setShowRemoveConfirm(false)}
                style={{ flex: 1, paddingVertical: 11, borderRadius: 10, borderWidth: 1, borderColor: theme.border, alignItems: 'center' }}
              >
                <Text style={{ fontWeight: '700', color: theme.textPrimary }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => handleQuickRemoveMala(1)}
                disabled={actionBusy}
                style={{ flex: 1, paddingVertical: 11, borderRadius: 10, backgroundColor: '#DC2626', alignItems: 'center' }}
              >
                {actionBusy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={{ fontWeight: '800', color: '#FFFFFF' }}>Remove</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Manual Edit Today's Mala Count Modal */}
      <Modal visible={showEditModal} transparent animationType="fade">
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <View style={{ width: '100%', maxWidth: 360, backgroundColor: theme.surface, borderRadius: 18, padding: 20 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: theme.textPrimary, marginBottom: 6 }}>
              Correct Today's Mala Count
            </Text>
            <Text style={{ fontSize: 12, color: theme.textSecondary, marginBottom: 12 }}>
              Beads recalculate automatically (1 Mala = 108 beads).
            </Text>
            <TextInput
              style={{
                borderWidth: 1.5,
                borderColor: Colors.primary,
                borderRadius: 12,
                paddingVertical: 10,
                paddingHorizontal: 14,
                fontSize: 20,
                fontWeight: '900',
                textAlign: 'center',
                color: theme.textPrimary,
                backgroundColor: theme.surfaceSubtle,
              }}
              keyboardType="number-pad"
              value={editValue}
              onChangeText={setEditValue}
              placeholder="0"
              placeholderTextColor={theme.textMuted}
            />
            <Text style={{ textAlign: 'center', fontSize: 13, fontWeight: '800', color: Colors.primary, marginTop: 8, marginBottom: 16 }}>
              = {(Math.max(0, parseInt(editValue, 10) || 0) * 108).toLocaleString()} Total Beads
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setShowEditModal(false)}
                style={{ flex: 1, paddingVertical: 11, borderRadius: 10, borderWidth: 1, borderColor: theme.border, alignItems: 'center' }}
              >
                <Text style={{ fontWeight: '700', color: theme.textPrimary }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSaveEditedToday}
                disabled={actionBusy}
                style={{ flex: 1, paddingVertical: 11, borderRadius: 10, backgroundColor: Colors.primary, alignItems: 'center' }}
              >
                {actionBusy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={{ fontWeight: '800', color: '#FFFFFF' }}>Save</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  greetingSection: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  greetingSub: {
    fontSize: 13,
    fontWeight: '500',
  },
  greetingName: {
    fontSize: 22,
    fontWeight: '800',
  },
  calendarBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
  },
  calendarBadgeText: {
    color: Colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  quickCountBadge: {
    backgroundColor: Colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 3,
  },
  quickCountText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  sadhanaCard: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    marginBottom: 8,
  },
  sadhanaTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sadhanaLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  sadhanaValue: {
    fontSize: 24,
    fontWeight: '800',
    marginTop: 2,
  },
  streakBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFF3E0',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  streakText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#D96200',
  },
  progressTrack: {
    width: '100%',
    height: 8,
    borderRadius: 4,
    backgroundColor: '#E5E7EB',
    overflow: 'hidden',
  },
  progressBar: {
    height: '100%',
    borderRadius: 4,
  },
  progressHint: {
    fontSize: 11,
    marginTop: 6,
  },
  quoteCard: {
    backgroundColor: '#FFFBEA',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 14,
    marginVertical: 10,
  },
  quoteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  quoteTag: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.accentGoldDark,
    letterSpacing: 0.5,
  },
  quoteText: {
    fontSize: 13,
    lineHeight: 20,
    fontStyle: 'italic',
    color: '#4B5563',
  },
  quoteAuthor: {
    fontSize: 11,
    fontWeight: '700',
    color: '#8A6D1C',
    textAlign: 'right',
    marginTop: 4,
  },
  shortcutsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 12,
  },
  shortcutItem: {
    width: '23%',
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  shortcutIconBg: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  shortcutLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  seeAllText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.primary,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    borderRadius: 14,
    borderWidth: 1,
    gap: 8,
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
  },

  // ── Today's Sadhana Hero Card ──────────────────────────────
  sadhanaHeroCard: {
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    marginBottom: 10,
    shadowColor: '#FF7A00',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.07,
    shadowRadius: 10,
    elevation: 3,
  },
  sadhanaHeroHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  sadhanaHeroLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  sadhanaHeroCount: {
    fontSize: 42,
    fontWeight: '900',
    lineHeight: 46,
  },
  sadhanaHeroUnit: {
    fontSize: 14,
    fontWeight: '600',
  },
  sadhanaHeroRight: {
    alignItems: 'flex-end',
    gap: 6,
  },
  sessionsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
  },
  sessionsBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.primary,
  },
  startBtn: {
    backgroundColor: Colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 4,
  },
  startBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
  },
  heroProgressTrack: {
    width: '100%',
    height: 10,
    borderRadius: 5,
    backgroundColor: '#F0E6D3',
    overflow: 'hidden',
    marginBottom: 2,
  },
  heroProgressBar: {
    height: '100%',
    borderRadius: 5,
    backgroundColor: Colors.primary,
  },
  pocketDivider: {
    height: 1,
    backgroundColor: '#F0E6D3',
    marginVertical: 14,
  },
  pocketGridTitle: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  pocketGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pocketGridItem: {
    width: '30%',
    flexGrow: 1,
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 10,
    alignItems: 'center',
    gap: 2,
    minWidth: 90,
    maxWidth: '32%',
    position: 'relative',
  },
  pocketDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  pocketEmoji: {
    fontSize: 22,
    marginBottom: 2,
  },
  pocketGridCount: {
    fontSize: 22,
    fontWeight: '900',
    lineHeight: 26,
  },
  pocketGridName: {
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 13,
  },
  pocketGridHindi: {
    fontSize: 9,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 1,
  },
  pocketActivePill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
    marginTop: 4,
  },
  pocketActivePillText: {
    color: '#fff',
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  emptyMalaBox: {
    alignItems: 'center',
    paddingVertical: 16,
    gap: 8,
  },
  emptyMalaText: {
    fontSize: 13,
    fontWeight: '500',
  },
  emptyMalaBtn: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
  },
  emptyMalaBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '800',
  },

  // ── Stats Row ─────────────────────────────────────────────
  statsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    gap: 2,
  },
  statBoxValue: {
    fontSize: 16,
    fontWeight: '900',
  },
  statBoxLabel: {
    fontSize: 9,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
});

