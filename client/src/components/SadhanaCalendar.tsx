import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Modal,
  TextInput,
  ScrollView,
  Alert,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { useThemeStore } from '../store/themeStore';
import { useAuthStore } from '../store/authStore';
import { useCounterStore } from '../store/counterStore';
import { apiClient } from '../api/client';
import { MALA_POCKETS, MalaPocketId } from '../constants/malaTypes';

interface DayData {
  date: string;
  totalBeads: number;
  totalMalas: number;
  sessionsCount: number;
  pockets: Record<string, number>;
  sessions: Array<{
    id: string;
    beadCount: number;
    targetCount: number;
    durationSeconds: number;
    completedTarget: boolean;
    malaType: string;
    note?: string;
    time?: string;
    completedAt?: string;
  }>;
}

interface CalendarMonthData {
  month: string; // YYYY-MM
  totalMalasInMonth: number;
  totalBeadsInMonth: number;
  activeDaysInMonth: number;
  days: Record<string, DayData>;
}

interface SadhanaCalendarProps {
  onSelectDateForLiveCounter?: (dateStr: string) => void;
}

export const SadhanaCalendar: React.FC<SadhanaCalendarProps> = ({
  onSelectDateForLiveCounter,
}) => {
  const { mode, t } = useThemeStore();
  const theme = Colors[mode];
  const { updateWalletBalance, updatePockets } = useAuthStore();
  const { setSelectedDate, setStatsFromServer } = useCounterStore();

  const now = new Date();
  const [currentYear, setCurrentYear] = useState(now.getFullYear());
  const [currentMonth, setCurrentMonth] = useState(now.getMonth()); // 0-indexed

  // Today string YYYY-MM-DD
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const [selectedDate, setSelectedDateState] = useState(todayStr);

  const [calendarData, setCalendarData] = useState<CalendarMonthData | null>(null);
  const [loading, setLoading] = useState(false);

  // Modal for logging Mala count for a date
  const [showLogModal, setShowLogModal] = useState(false);
  const [logMalaAmount, setLogMalaAmount] = useState('1'); // 1 Mala
  const [logBeadsPerMala, setLogBeadsPerMala] = useState<number>(108); // 21 | 56 | 108
  const [logPocket, setLogPocket] = useState<MalaPocketId>('daily_sankalp');
  const [logNote, setLogNote] = useState('');
  const [submittingLog, setSubmittingLog] = useState(false);
  const [logError, setLogError] = useState('');
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');

  // Remove Mala modal state
  const [showRemoveModal, setShowRemoveModal] = useState(false);
  const [removeAmount, setRemoveAmount] = useState('1');
  const [removeError, setRemoveError] = useState('');
  const [removing, setRemoving] = useState(false);

  // Manual Edit / Correct Count modal state
  const [showEditModal, setShowEditModal] = useState(false);
  const [editCountValue, setEditCountValue] = useState('0');
  const [editError, setEditError] = useState('');
  const [editing, setEditing] = useState(false);

  // Per-session Edit / Delete modal state
  const [selectedSession, setSelectedSession] = useState<any | null>(null);
  const [sessEditMalas, setSessEditMalas] = useState('1');
  const [sessEditPocket, setSessEditPocket] = useState<MalaPocketId>('daily_sankalp');
  const [sessEditBeadsPerMala, setSessEditBeadsPerMala] = useState<number>(108);
  const [sessEditNote, setSessEditNote] = useState('');
  const [sessEditError, setSessEditError] = useState('');
  const [sessSaving, setSessSaving] = useState(false);
  const [showSessDeleteConfirm, setShowSessDeleteConfirm] = useState(false);

  // Day Card View / Edit Mode toggle & inline editing state
  const [dayMode, setDayMode] = useState<'view' | 'edit'>('view');
  const [inlineDrafts, setInlineDrafts] = useState<Record<string, string>>({});
  const [inlineSavingId, setInlineSavingId] = useState<string | null>(null);
  const [inlineDeleteId, setInlineDeleteId] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState('');

  const monthParam = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;

  const fetchCalendar = useCallback(async () => {
    setLoading(true);
    try {
      const res: any = await apiClient.get(`/counter/calendar?month=${monthParam}`);
      if (res.data) {
        setCalendarData(res.data);
      }
    } catch {
      // offline fallback
    } finally {
      setLoading(false);
    }
  }, [monthParam]);

  useEffect(() => {
    fetchCalendar();
  }, [fetchCalendar]);

  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear((y) => y - 1);
    } else {
      setCurrentMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear((y) => y + 1);
    } else {
      setCurrentMonth((m) => m + 1);
    }
  };

  const handleJumpToToday = () => {
    const today = new Date();
    setCurrentYear(today.getFullYear());
    setCurrentMonth(today.getMonth());
    setSelectedDateState(todayStr);
  };

  // Generate calendar grid
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const firstDayWeekday = new Date(currentYear, currentMonth, 1).getDay(); // 0 = Sun

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // Cells before day 1
  const leadingBlanks = Array.from({ length: firstDayWeekday }, (_, i) => i);
  // Month days
  const monthDays = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  // Selected day details
  const selectedDayData: DayData | undefined = calendarData?.days?.[selectedDate];

  // Quick Mala presets for logging modal
  const malaPresets = [1, 2, 5, 11, 21, 51, 108];

  const handleSaveLogForDate = async () => {
    if (submittingLog) return;
    setLogError('');
    const parsedMalas = parseInt(logMalaAmount, 10);
    if (isNaN(parsedMalas) || parsedMalas <= 0) {
      const msg = 'Please enter a valid number of Mala (at least 1).';
      setLogError(msg);
      if (Platform.OS !== 'web') Alert.alert('Notice', msg);
      return;
    }

    setSubmittingLog(true);
    try {
      const res: any = await apiClient.post('/counter/log-date', {
        date: selectedDate,
        malas: parsedMalas,
        beads: parsedMalas * logBeadsPerMala,
        beadsPerMala: logBeadsPerMala,
        malaType: logPocket,
        note: logNote.trim() || undefined,
      });

      const payload = res?.data ?? res;
      if (payload?.walletBalance !== undefined) {
        updateWalletBalance(payload.walletBalance);
      }
      if (payload?.pockets) {
        updatePockets(payload.pockets);
      }
      if (payload?.statistics) {
        setStatsFromServer(payload.statistics);
      }

      await fetchCalendar();
      setShowLogModal(false);
      setLogNote('');
      const selectedPocketObj = MALA_POCKETS.find((p) => p.id === logPocket);
      const successText = `${parsedMalas} Mala saved to ${selectedPocketObj?.title || logPocket} for ${formatDisplayDate(selectedDate)}!`;
      setSaveSuccessMsg(successText);
      setTimeout(() => setSaveSuccessMsg(''), 4500);
      if (Platform.OS !== 'web') {
        Alert.alert('Mala Saved! 🙏', successText);
      }
    } catch (err: any) {
      const errMsg =
        err?.response?.data?.message ||
        err?.message ||
        'Failed to save Mala to your account. Please check your connection and try again.';
      const formatted = Array.isArray(errMsg) ? errMsg.join(', ') : String(errMsg);
      setLogError(formatted);
      if (Platform.OS !== 'web') {
        Alert.alert('Error', formatted);
      }
    } finally {
      setSubmittingLog(false);
    }
  };

  const handleConfirmRemoveMala = async () => {
    if (removing) return;
    setRemoveError('');
    const currentTotal = selectedDayData?.totalMalas || 0;
    if (currentTotal <= 0) {
      setRemoveError('Count is already 0. Nothing to remove.');
      return;
    }
    const parsedRemove = parseInt(removeAmount, 10);
    if (isNaN(parsedRemove) || parsedRemove <= 0) {
      setRemoveError('Please enter at least 1 Mala to remove.');
      return;
    }

    setRemoving(true);
    try {
      const res: any = await apiClient.post('/counter/remove-mala', {
        date: selectedDate,
        malas: parsedRemove,
      });
      const payload = res?.data ?? res;
      if (payload?.walletBalance !== undefined) {
        updateWalletBalance(payload.walletBalance);
      }
      if (payload?.pockets) {
        updatePockets(payload.pockets);
      }
      if (payload?.statistics) {
        setStatsFromServer(payload.statistics);
      }
      await fetchCalendar();
      setShowRemoveModal(false);
      setRemoveAmount('1');
      const newTotal = payload?.totalMalas ?? Math.max(0, currentTotal - parsedRemove);
      const msg = `Removed ${payload?.removedMalas ?? parsedRemove} Mala. New total: ${newTotal} Mala (${(newTotal * 108).toLocaleString()} beads).`;
      setSaveSuccessMsg(msg);
      setTimeout(() => setSaveSuccessMsg(''), 4500);
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Failed to remove Mala.';
      setRemoveError(Array.isArray(errMsg) ? errMsg.join(', ') : String(errMsg));
    } finally {
      setRemoving(false);
    }
  };

  const handleSaveCorrectedCount = async () => {
    if (editing) return;
    setEditError('');
    const parsedTarget = parseInt(editCountValue, 10);
    if (isNaN(parsedTarget) || parsedTarget < 0) {
      setEditError('Please enter a valid Mala count (0 or more).');
      return;
    }

    setEditing(true);
    try {
      const res: any = await apiClient.post('/counter/set-count', {
        date: selectedDate,
        totalMalas: parsedTarget,
        malaType: logPocket,
      });
      const payload = res?.data ?? res;
      if (payload?.walletBalance !== undefined) {
        updateWalletBalance(payload.walletBalance);
      }
      if (payload?.pockets) {
        updatePockets(payload.pockets);
      }
      if (payload?.statistics) {
        setStatsFromServer(payload.statistics);
      }
      await fetchCalendar();
      setShowEditModal(false);
      const finalMalas = payload?.totalMalas ?? parsedTarget;
      const msg = `Count updated to ${finalMalas} Mala (${(finalMalas * 108).toLocaleString()} beads).`;
      setSaveSuccessMsg(msg);
      setTimeout(() => setSaveSuccessMsg(''), 4500);
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Failed to update Mala count.';
      setEditError(Array.isArray(errMsg) ? errMsg.join(', ') : String(errMsg));
    } finally {
      setEditing(false);
    }
  };

  const openSessionEditor = (sess: any) => {
    const detectedPerMala =
      sess.beadsPerMala && [21, 56, 108].includes(sess.beadsPerMala)
        ? sess.beadsPerMala
        : sess.beadCount % 108 === 0
        ? 108
        : sess.beadCount % 56 === 0
        ? 56
        : sess.beadCount % 21 === 0
        ? 21
        : 108;
    const detectedMalas =
      sess.malas ?? (Math.floor(sess.beadCount / detectedPerMala) || 1);

    setSelectedSession(sess);
    setSessEditMalas(String(detectedMalas));
    setSessEditPocket((sess.malaType || 'daily_sankalp') as MalaPocketId);
    setSessEditBeadsPerMala(detectedPerMala);
    setSessEditNote(sess.note || '');
    setSessEditError('');
    setShowSessDeleteConfirm(false);
  };

  const getSessionMeta = (sess: any) => {
    const perMala =
      sess.beadsPerMala && [21, 56, 108].includes(sess.beadsPerMala)
        ? sess.beadsPerMala
        : sess.beadCount % 108 === 0
        ? 108
        : sess.beadCount % 56 === 0
        ? 56
        : sess.beadCount % 21 === 0
        ? 21
        : 108;
    const malas = sess.malas ?? (Math.floor(sess.beadCount / perMala) || 1);
    return { perMala, malas };
  };

  const handleToggleDayMode = (nextMode: 'view' | 'edit') => {
    setInlineError('');
    setInlineDeleteId(null);
    if (nextMode === 'edit' && selectedDayData?.sessions) {
      const drafts: Record<string, string> = {};
      for (const s of selectedDayData.sessions) {
        drafts[s.id] = String(getSessionMeta(s).malas);
      }
      setInlineDrafts(drafts);
    }
    setDayMode(nextMode);
  };

  const handleInlineSaveSession = async (sess: any) => {
    if (inlineSavingId) return;
    setInlineError('');
    const { perMala } = getSessionMeta(sess);
    const rawVal = inlineDrafts[sess.id] ?? '';
    const parsedMalas = parseInt(rawVal, 10);
    if (isNaN(parsedMalas) || parsedMalas < 0) {
      setInlineError('Please enter a valid Mala number (0 or more).');
      return;
    }

    setInlineSavingId(sess.id);
    try {
      const res: any = await apiClient.patch(`/counter/session/${sess.id}`, {
        malas: parsedMalas,
        malaType: sess.malaType,
        beadsPerMala: perMala,
      });
      const payload = res?.data ?? res;
      if (payload?.walletBalance !== undefined) updateWalletBalance(payload.walletBalance);
      if (payload?.pockets) updatePockets(payload.pockets);
      if (payload?.statistics) setStatsFromServer(payload.statistics);
      await fetchCalendar();
      const msg =
        parsedMalas === 0
          ? 'Mala entry removed.'
          : `Saved ${parsedMalas} Mala (${(parsedMalas * perMala).toLocaleString()} beads)!`;
      setSaveSuccessMsg(msg);
      setTimeout(() => setSaveSuccessMsg(''), 3500);
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Failed to save change.';
      setInlineError(Array.isArray(errMsg) ? errMsg.join(', ') : String(errMsg));
    } finally {
      setInlineSavingId(null);
    }
  };

  const handleInlineDeleteSession = async (sess: any) => {
    if (inlineSavingId) return;
    setInlineError('');
    setInlineSavingId(sess.id);
    try {
      const res: any = await apiClient.delete(`/counter/session/${sess.id}`);
      const payload = res?.data ?? res;
      if (payload?.walletBalance !== undefined) updateWalletBalance(payload.walletBalance);
      if (payload?.pockets) updatePockets(payload.pockets);
      if (payload?.statistics) setStatsFromServer(payload.statistics);
      await fetchCalendar();
      setInlineDeleteId(null);
      setSaveSuccessMsg('Mala entry deleted.');
      setTimeout(() => setSaveSuccessMsg(''), 3500);
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Failed to delete entry.';
      setInlineError(Array.isArray(errMsg) ? errMsg.join(', ') : String(errMsg));
    } finally {
      setInlineSavingId(null);
    }
  };

  const handleSaveSessionEdit = async () => {
    if (!selectedSession || sessSaving) return;
    setSessEditError('');
    const parsedMalas = parseInt(sessEditMalas, 10);
    if (isNaN(parsedMalas) || parsedMalas < 0) {
      setSessEditError('Please enter a valid Mala number (0 or more).');
      return;
    }

    setSessSaving(true);
    try {
      const res: any = await apiClient.patch(`/counter/session/${selectedSession.id}`, {
        malas: parsedMalas,
        malaType: sessEditPocket,
        beadsPerMala: sessEditBeadsPerMala,
        note: sessEditNote,
      });
      const payload = res?.data ?? res;
      if (payload?.walletBalance !== undefined) {
        updateWalletBalance(payload.walletBalance);
      }
      if (payload?.pockets) {
        updatePockets(payload.pockets);
      }
      if (payload?.statistics) {
        setStatsFromServer(payload.statistics);
      }
      await fetchCalendar();
      setSelectedSession(null);
      setShowSessDeleteConfirm(false);
      const msg =
        parsedMalas === 0
          ? 'Mala session deleted.'
          : `Updated session to ${parsedMalas} Mala (${(parsedMalas * sessEditBeadsPerMala).toLocaleString()} beads).`;
      setSaveSuccessMsg(msg);
      setTimeout(() => setSaveSuccessMsg(''), 4000);
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Failed to update session.';
      setSessEditError(Array.isArray(errMsg) ? errMsg.join(', ') : String(errMsg));
    } finally {
      setSessSaving(false);
    }
  };

  const handleDeleteSelectedSession = async () => {
    if (!selectedSession || sessSaving) return;
    setSessEditError('');
    setSessSaving(true);
    try {
      const res: any = await apiClient.delete(`/counter/session/${selectedSession.id}`);
      const payload = res?.data ?? res;
      if (payload?.walletBalance !== undefined) {
        updateWalletBalance(payload.walletBalance);
      }
      if (payload?.pockets) {
        updatePockets(payload.pockets);
      }
      if (payload?.statistics) {
        setStatsFromServer(payload.statistics);
      }
      await fetchCalendar();
      setSelectedSession(null);
      setShowSessDeleteConfirm(false);
      setSaveSuccessMsg('Mala session removed.');
      setTimeout(() => setSaveSuccessMsg(''), 4000);
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Failed to delete session.';
      setSessEditError(Array.isArray(errMsg) ? errMsg.join(', ') : String(errMsg));
    } finally {
      setSessSaving(false);
    }
  };

  const handleStartLiveCounterForDate = () => {
    setSelectedDate(selectedDate);
    if (onSelectDateForLiveCounter) {
      onSelectDateForLiveCounter(selectedDate);
    }
  };

  const formatDisplayDate = (dStr: string) => {
    try {
      const parts = dStr.split('-');
      const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      return d.toLocaleDateString(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return dStr;
    }
  };

  return (
    <View style={styles.container}>
      {/* Month Navigation & Controls Header */}
      <View style={[styles.headerCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <View style={styles.headerTopRow}>
          <TouchableOpacity
            onPress={handlePrevMonth}
            style={[styles.navBtn, { borderColor: theme.border }]}
            activeOpacity={0.7}
          >
            <Ionicons name="chevron-back" size={20} color={theme.textPrimary} />
          </TouchableOpacity>

          <View style={styles.monthTitleBox}>
            <Text style={[styles.monthTitleText, { color: theme.textPrimary }]}>
              {monthNames[currentMonth]} {currentYear}
            </Text>
            <Text style={styles.sanskritMonthSub}>मासिक साधना पंचांग</Text>
          </View>

          <TouchableOpacity
            onPress={handleNextMonth}
            style={[styles.navBtn, { borderColor: theme.border }]}
            activeOpacity={0.7}
          >
            <Ionicons name="chevron-forward" size={20} color={theme.textPrimary} />
          </TouchableOpacity>
        </View>

        <View style={styles.quickJumpRow}>
          <TouchableOpacity
            onPress={handleJumpToToday}
            style={[styles.todayJumpBtn, { backgroundColor: '#FFF7ED', borderColor: '#FED7AA' }]}
            activeOpacity={0.8}
          >
            <Ionicons name="today-outline" size={15} color={Colors.primary} />
            <Text style={styles.todayJumpText}>Jump to Today</Text>
          </TouchableOpacity>
        </View>

        {/* Monthly Summary Statistics Banner */}
        <View style={[styles.monthlyStatsBanner, { backgroundColor: theme.surfaceSubtle }]}>
          <View style={styles.monthStatItem}>
            <Text style={styles.monthStatNumber}>
              {calendarData?.totalMalasInMonth ?? 0}
            </Text>
            <Text style={[styles.monthStatLabel, { color: theme.textSecondary }]}>
              Month Malas 📿
            </Text>
          </View>

          <View style={styles.monthStatDivider} />

          <View style={styles.monthStatItem}>
            <Text style={[styles.monthStatNumber, { color: Colors.accentGoldDark }]}>
              {(calendarData?.totalBeadsInMonth ?? 0).toLocaleString()}
            </Text>
            <Text style={[styles.monthStatLabel, { color: theme.textSecondary }]}>
              Total Beads
            </Text>
          </View>

          <View style={styles.monthStatDivider} />

          <View style={styles.monthStatItem}>
            <Text style={[styles.monthStatNumber, { color: '#EA580C' }]}>
              {calendarData?.activeDaysInMonth ?? 0}
            </Text>
            <Text style={[styles.monthStatLabel, { color: theme.textSecondary }]}>
              Chanted Days 🔥
            </Text>
          </View>
        </View>
      </View>

      {/* Interactive Calendar Grid */}
      <View style={[styles.calendarCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        {/* Weekday Labels Header */}
        <View style={styles.weekdaysRow}>
          {weekdayNames.map((w, idx) => (
            <View key={w} style={styles.weekdayCell}>
              <Text
                style={[
                  styles.weekdayText,
                  idx === 0 || idx === 6 ? { color: Colors.primary } : { color: theme.textSecondary },
                ]}
              >
                {w}
              </Text>
            </View>
          ))}
        </View>

        {loading ? (
          <View style={styles.calendarLoadingBox}>
            <ActivityIndicator size="small" color={Colors.primary} />
            <Text style={[styles.loadingNotice, { color: theme.textSecondary }]}>
              Loading Sadhana Dates...
            </Text>
          </View>
        ) : (
          <View style={styles.gridContainer}>
            {/* Blank offset cells */}
            {leadingBlanks.map((b) => (
              <View key={`blank-${b}`} style={styles.dayCellEmpty} />
            ))}

            {/* Days in Month */}
            {monthDays.map((dayNum) => {
              const dateKey = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
              const isSelected = selectedDate === dateKey;
              const isToday = todayStr === dateKey;
              const dayRecord = calendarData?.days?.[dateKey];
              const hasChanted = Boolean(dayRecord && dayRecord.totalMalas > 0);

              return (
                <TouchableOpacity
                  key={`day-${dayNum}`}
                  onPress={() => {
                    setSelectedDateState(dateKey);
                    setDayMode('view');
                    setInlineDeleteId(null);
                    setInlineError('');
                  }}
                  activeOpacity={0.7}
                  style={[
                    styles.dayCell,
                    isSelected && {
                      backgroundColor: '#FFF7ED',
                      borderColor: Colors.primary,
                      borderWidth: 2,
                    },
                    !isSelected && isToday && {
                      borderColor: '#FDBA74',
                      borderWidth: 1.5,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.dayNumberText,
                      isSelected && { color: Colors.primary, fontWeight: '800' },
                      !isSelected && isToday && { color: Colors.primary, fontWeight: '700' },
                      !isSelected && !isToday && { color: theme.textPrimary },
                    ]}
                  >
                    {dayNum}
                  </Text>

                  {/* Mala Count Pill / Indicator on this date */}
                  {hasChanted ? (
                    <View style={styles.malaCountBadge}>
                      <Text style={styles.malaCountBadgeText}>
                        {dayRecord!.totalMalas}📿
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.malaPlaceholderDot} />
                  )}

                  {isToday && <View style={styles.todayIndicatorBar} />}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>

      {/* Selected Date Details & Actions Card */}
      <View style={[styles.detailCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <View style={styles.detailHeaderRow}>
          <View>
            <View style={styles.detailDateTag}>
              <Ionicons name="calendar-outline" size={14} color={Colors.primary} />
              <Text style={styles.detailDateTagText}>Selected Sadhana Date</Text>
            </View>
            <Text style={[styles.detailDateTitle, { color: theme.textPrimary }]}>
              {formatDisplayDate(selectedDate)}
            </Text>
          </View>

          {/* Right controls: View / Edit Mode Toggle + Log Mala */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {selectedDayData && selectedDayData.totalMalas > 0 && (
              <View
                style={{
                  flexDirection: 'row',
                  backgroundColor: mode === 'dark' ? '#2A2A2A' : '#F3F4F6',
                  borderRadius: 12,
                  padding: 3,
                  borderWidth: 1,
                  borderColor: theme.border,
                }}
              >
                <TouchableOpacity
                  onPress={() => handleToggleDayMode('view')}
                  activeOpacity={0.85}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingVertical: 6,
                    paddingHorizontal: 11,
                    borderRadius: 9,
                    backgroundColor: dayMode === 'view' ? theme.surface : 'transparent',
                    shadowColor: dayMode === 'view' ? '#000' : 'transparent',
                    shadowOpacity: dayMode === 'view' ? 0.08 : 0,
                    shadowRadius: 3,
                    elevation: dayMode === 'view' ? 2 : 0,
                  }}
                >
                  <Ionicons
                    name="eye-outline"
                    size={14}
                    color={dayMode === 'view' ? theme.textPrimary : theme.textSecondary}
                  />
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '800',
                      color: dayMode === 'view' ? theme.textPrimary : theme.textSecondary,
                    }}
                  >
                    View
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => handleToggleDayMode('edit')}
                  activeOpacity={0.85}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingVertical: 6,
                    paddingHorizontal: 11,
                    borderRadius: 9,
                    backgroundColor: dayMode === 'edit' ? Colors.primary : 'transparent',
                    shadowColor: dayMode === 'edit' ? Colors.primary : 'transparent',
                    shadowOpacity: dayMode === 'edit' ? 0.25 : 0,
                    shadowRadius: 4,
                    elevation: dayMode === 'edit' ? 2 : 0,
                  }}
                >
                  <Ionicons
                    name="create-outline"
                    size={14}
                    color={dayMode === 'edit' ? '#FFFFFF' : theme.textSecondary}
                  />
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '800',
                      color: dayMode === 'edit' ? '#FFFFFF' : theme.textSecondary,
                    }}
                  >
                    Edit
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity
              onPress={() => {
                setLogError('');
                setShowLogModal(true);
              }}
              style={styles.addMalaDateBtn}
              activeOpacity={0.85}
            >
              <Ionicons name="add-circle" size={18} color="#FFFFFF" />
              <Text style={styles.addMalaDateBtnText}>Log Mala</Text>
            </TouchableOpacity>
          </View>
        </View>

        {saveSuccessMsg ? (
          <View
            style={{
              backgroundColor: '#ECFDF5',
              borderColor: '#6EE7B7',
              borderWidth: 1,
              borderRadius: 12,
              padding: 12,
              marginBottom: 12,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Ionicons name="checkmark-circle" size={20} color="#059669" />
            <Text style={{ color: '#065F46', fontSize: 13, fontWeight: '700', flex: 1 }}>
              {saveSuccessMsg}
            </Text>
          </View>
        ) : null}

        {selectedDayData && selectedDayData.totalMalas > 0 ? (
          <View style={styles.dayStatsContainer}>
            {/* Total Count Summary */}
            <View style={[styles.dayTotalBanner, { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' }]}>
              <View style={styles.dayTotalLeft}>
                <Text style={{ fontSize: 24 }}>📿</Text>
                <View>
                  <Text style={styles.dayTotalTitle}>
                    {selectedDayData.totalMalas} Mala Completed
                  </Text>
                  <Text style={styles.dayTotalSub}>
                    {(selectedDayData.totalMalas * 108).toLocaleString()} beads completed (1 Mala = 108 beads)
                  </Text>
                </View>
              </View>
            </View>

            {/* Quick Mala Management Controls */}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, marginBottom: 6, flexWrap: 'wrap' }}>
              <TouchableOpacity
                onPress={() => {
                  setLogError('');
                  setShowLogModal(true);
                }}
                style={{
                  flex: 1,
                  minWidth: 100,
                  backgroundColor: Colors.primary,
                  paddingVertical: 9,
                  paddingHorizontal: 10,
                  borderRadius: 10,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                }}
                activeOpacity={0.85}
              >
                <Ionicons name="add-circle-outline" size={16} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>Add Mala</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setRemoveError('');
                  setRemoveAmount('1');
                  setShowRemoveModal(true);
                }}
                disabled={selectedDayData.totalMalas <= 0}
                style={{
                  flex: 1,
                  minWidth: 100,
                  backgroundColor: '#FEF2F2',
                  borderColor: '#FCA5A5',
                  borderWidth: 1,
                  paddingVertical: 9,
                  paddingHorizontal: 10,
                  borderRadius: 10,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  opacity: selectedDayData.totalMalas <= 0 ? 0.45 : 1,
                }}
                activeOpacity={0.85}
              >
                <Ionicons name="remove-circle-outline" size={16} color="#DC2626" />
                <Text style={{ color: '#DC2626', fontSize: 12, fontWeight: '800' }}>Remove Mala</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setEditError('');
                  setEditCountValue(String(selectedDayData.totalMalas || 0));
                  setShowEditModal(true);
                }}
                style={{
                  flex: 1,
                  minWidth: 95,
                  backgroundColor: '#FFF7ED',
                  borderColor: '#FED7AA',
                  borderWidth: 1,
                  paddingVertical: 9,
                  paddingHorizontal: 10,
                  borderRadius: 10,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                }}
                activeOpacity={0.85}
              >
                <Ionicons name="create-outline" size={16} color={Colors.primary} />
                <Text style={{ color: Colors.primary, fontSize: 12, fontWeight: '800' }}>Edit Count</Text>
              </TouchableOpacity>
            </View>

            {/* 6 Sacred Pockets Breakdown on this date */}
            <Text style={[styles.pocketsBreakdownTitle, { color: theme.textSecondary }]}>
              Sacred Pockets Credited on this Date:
            </Text>
            <View style={styles.pocketsMiniGrid}>
              {MALA_POCKETS.map((pkt) => {
                const count = selectedDayData.pockets?.[pkt.id] || 0;
                if (count <= 0) return null;
                return (
                  <View
                    key={pkt.id}
                    style={[
                      styles.pocketPillItem,
                      { backgroundColor: pkt.bgLight, borderColor: pkt.borderColor },
                    ]}
                  >
                    <Text style={{ fontSize: 14 }}>{pkt.symbol}</Text>
                    <Text style={[styles.pocketPillText, { color: pkt.color }]}>
                      {pkt.title}: <Text style={{ fontWeight: '800' }}>{count} Mala</Text>
                    </Text>
                  </View>
                );
              })}
            </View>

            {/* Sessions Timeline on this date */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, marginBottom: 6 }}>
              <Text style={[styles.timelineTitle, { color: theme.textSecondary, marginTop: 0, marginBottom: 0 }]}>
                {dayMode === 'edit' ? 'Edit Each Mala Entry:' : 'Recorded Japa Sessions:'}
              </Text>
              {dayMode === 'edit' && (
                <Text style={{ fontSize: 11, color: Colors.primary, fontWeight: '700' }}>
                  Edit & tap Save
                </Text>
              )}
            </View>

            {inlineError ? (
              <View style={{ backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', borderWidth: 1, borderRadius: 10, padding: 8, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="alert-circle" size={16} color="#DC2626" />
                <Text style={{ color: '#991B1B', fontSize: 12, fontWeight: '600', flex: 1 }}>{inlineError}</Text>
              </View>
            ) : null}

            {selectedDayData.sessions.map((sess, idx) => {
              const { perMala, malas } = getSessionMeta(sess);
              const pktObj = MALA_POCKETS.find((p) => p.id === sess.malaType);
              const draftStr = inlineDrafts[sess.id] ?? String(malas);
              const draftNum = Math.max(0, parseInt(draftStr, 10) || 0);
              const isRowSaving = inlineSavingId === sess.id;
              const isConfirmingDelete = inlineDeleteId === sess.id;

              if (dayMode === 'view') {
                return (
                  <View
                    key={sess.id || idx}
                    style={[
                      styles.sessionRow,
                      {
                        borderColor: theme.border,
                        backgroundColor: mode === 'dark' ? '#1F1F1F' : '#FFFFFF',
                        borderRadius: 12,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        marginBottom: 8,
                        borderWidth: 1,
                        flexWrap: 'wrap',
                        gap: 6,
                      },
                    ]}
                  >
                    <View style={styles.sessionTimeBadge}>
                      <Ionicons name="time-outline" size={13} color="#6B7280" />
                      <Text style={styles.sessionTimeText}>{sess.time || 'Completed'}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 120, marginHorizontal: 6 }}>
                      <Text style={[styles.sessionBeadsText, { color: theme.textPrimary }]}>
                        {sess.beadCount.toLocaleString()} beads{' '}
                        <Text style={{ color: Colors.primary, fontWeight: '800' }}>({malas} Mala)</Text>
                      </Text>
                      {sess.note ? (
                        <Text style={[styles.sessionNoteText, { color: Colors.accentGoldDark }]}>
                          "{sess.note}"
                        </Text>
                      ) : null}
                    </View>
                    <View
                      style={[
                        styles.sessionPocketTag,
                        {
                          backgroundColor: pktObj?.bgLight || '#FFF7ED',
                          borderColor: pktObj?.borderColor || '#FED7AA',
                          borderWidth: 1,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 12 }}>{pktObj?.symbol || '📿'}</Text>
                      <Text style={[styles.sessionPocketTagText, { color: pktObj?.color || Colors.primary }]}>
                        {pktObj?.title || sess.malaType.replace('_', ' ')}
                      </Text>
                    </View>
                  </View>
                );
              }

              // EDIT MODE: Responsive inline editor card for each Mala session
              return (
                <View
                  key={sess.id || idx}
                  style={{
                    backgroundColor: mode === 'dark' ? '#24201C' : '#FFFBF5',
                    borderColor: '#FDBA74',
                    borderWidth: 1.5,
                    borderRadius: 14,
                    padding: 12,
                    marginBottom: 10,
                    gap: 10,
                  }}
                >
                  {/* Top Info Row */}
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={{ fontSize: 14 }}>{pktObj?.symbol || '📿'}</Text>
                      <Text style={{ fontSize: 13, fontWeight: '800', color: pktObj?.color || theme.textPrimary }}>
                        {pktObj?.title || sess.malaType.replace('_', ' ')}
                      </Text>
                      <Text style={{ fontSize: 11, color: theme.textSecondary }}>
                        • {sess.time || 'Completed'}
                      </Text>
                    </View>
                    <View style={{ backgroundColor: '#FFEDD5', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 }}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#C2410C' }}>
                        = {(draftNum * perMala).toLocaleString()} beads ({perMala}b/Mala)
                      </Text>
                    </View>
                  </View>

                  {sess.note ? (
                    <Text style={{ fontSize: 11, fontStyle: 'italic', color: Colors.accentGoldDark }}>
                      "{sess.note}"
                    </Text>
                  ) : null}

                  {/* Controls Row (wraps cleanly on mobile) */}
                  {!isConfirmingDelete ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      {/* Stepper & Input */}
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          backgroundColor: theme.surface,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: Colors.primary,
                          paddingHorizontal: 4,
                          paddingVertical: 2,
                        }}
                      >
                        <TouchableOpacity
                          onPress={() => {
                            const next = Math.max(0, draftNum - 1);
                            setInlineDrafts((prev) => ({ ...prev, [sess.id]: String(next) }));
                          }}
                          disabled={isRowSaving}
                          style={{ padding: 6 }}
                        >
                          <Ionicons name="remove-circle" size={22} color={Colors.primary} />
                        </TouchableOpacity>
                        <TextInput
                          style={{
                            width: 58,
                            textAlign: 'center',
                            fontSize: 16,
                            fontWeight: '900',
                            color: theme.textPrimary,
                            paddingVertical: 4,
                          }}
                          keyboardType="number-pad"
                          value={draftStr}
                          onChangeText={(txt) =>
                            setInlineDrafts((prev) => ({ ...prev, [sess.id]: txt.replace(/[^0-9]/g, '') }))
                          }
                          editable={!isRowSaving}
                        />
                        <TouchableOpacity
                          onPress={() => {
                            const next = draftNum + 1;
                            setInlineDrafts((prev) => ({ ...prev, [sess.id]: String(next) }));
                          }}
                          disabled={isRowSaving}
                          style={{ padding: 6 }}
                        >
                          <Ionicons name="add-circle" size={22} color={Colors.primary} />
                        </TouchableOpacity>
                      </View>

                      {/* Action Buttons */}
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, justifyContent: 'flex-end', minWidth: 140 }}>
                        <TouchableOpacity
                          onPress={() => handleInlineSaveSession(sess)}
                          disabled={isRowSaving}
                          activeOpacity={0.85}
                          style={{
                            backgroundColor: Colors.primary,
                            paddingVertical: 9,
                            paddingHorizontal: 14,
                            borderRadius: 10,
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                          }}
                        >
                          {isRowSaving ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <>
                              <Ionicons name="checkmark" size={16} color="#FFFFFF" />
                              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>Save</Text>
                            </>
                          )}
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => setInlineDeleteId(sess.id)}
                          disabled={isRowSaving}
                          style={{
                            backgroundColor: '#FEF2F2',
                            borderColor: '#FCA5A5',
                            borderWidth: 1,
                            paddingVertical: 9,
                            paddingHorizontal: 10,
                            borderRadius: 10,
                          }}
                          accessibilityLabel="Delete entry"
                        >
                          <Ionicons name="trash-outline" size={16} color="#DC2626" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        backgroundColor: '#FEF2F2',
                        borderColor: '#FCA5A5',
                        borderWidth: 1,
                        borderRadius: 10,
                        padding: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <Text style={{ color: '#991B1B', fontSize: 12, fontWeight: '700' }}>
                        Delete this {malas} Mala entry?
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <TouchableOpacity
                          onPress={() => setInlineDeleteId(null)}
                          style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#FCA5A5' }}
                        >
                          <Text style={{ color: '#991B1B', fontSize: 12, fontWeight: '700' }}>Cancel</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => handleInlineDeleteSession(sess)}
                          disabled={isRowSaving}
                          style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#DC2626' }}
                        >
                          {isRowSaving ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>Delete</Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        ) : (
          <View style={styles.emptyDayNotice}>
            <Text style={{ fontSize: 32, marginBottom: 8 }}>🕉️</Text>
            <Text style={[styles.emptyDayText, { color: theme.textSecondary }]}>
              No Mala counted on this date yet.
            </Text>
            <Text style={[styles.emptyDaySub, { color: theme.textMuted }]}>
              Tap "Log Mala" above to record sadhana for this date, or switch to Live Counter!
            </Text>
          </View>
        )}

        {/* Live Counter Shortcut Button for Selected Date */}
        <TouchableOpacity
          onPress={handleStartLiveCounterForDate}
          style={[styles.countOnLiveBtn, { backgroundColor: Colors.primary }]}
          activeOpacity={0.88}
        >
          <Ionicons name="flower-outline" size={18} color="#FFFFFF" />
          <Text style={styles.countOnLiveBtnText}>
            Open Live Bead Counter for {selectedDate === todayStr ? 'Today' : selectedDate}
          </Text>
        </TouchableOpacity>
      </View>

      {/* ----------------- LOG MALA COUNT MODAL ----------------- */}
      <Modal visible={showLogModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, { backgroundColor: theme.surface }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderTitleBox}>
                <Text style={{ fontSize: 20 }}>📿</Text>
                <View>
                  <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
                    Save Mala
                  </Text>
                  <Text style={[styles.modalSub, { color: Colors.primary }]}>
                    {formatDisplayDate(selectedDate)}
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setShowLogModal(false)} style={styles.modalCloseBtn}>
                <Ionicons name="close" size={22} color={theme.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll}>
              {/* 1. Select Mala Type */}
              <Text style={[styles.modalFieldLabel, { color: theme.textPrimary }]}>
                1. Select Mala Type
              </Text>
              <View style={styles.pocketsSelectGrid}>
                {MALA_POCKETS.map((pkt) => {
                  const isChosen = logPocket === pkt.id;
                  return (
                    <TouchableOpacity
                      key={pkt.id}
                      onPress={() => setLogPocket(pkt.id)}
                      style={[
                        styles.pocketOptionCard,
                        {
                          backgroundColor: isChosen ? pkt.bgLight : theme.surfaceSubtle,
                          borderColor: isChosen ? pkt.color : theme.border,
                          borderWidth: isChosen ? 2 : 1,
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 16 }}>{pkt.symbol}</Text>
                      <View style={{ flex: 1, marginLeft: 6 }}>
                        <Text
                          style={[
                            styles.pocketOptionTitle,
                            { color: isChosen ? pkt.color : theme.textPrimary },
                          ]}
                          numberOfLines={1}
                        >
                          {pkt.title}
                        </Text>
                        <Text style={[styles.pocketOptionHindi, { color: theme.textSecondary }]}>
                          {pkt.hindiTitle}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 2. Beads per Mala (21 / 56 / 108) */}
              <Text style={[styles.modalFieldLabel, { color: theme.textPrimary, marginTop: 14 }]}>
                2. Beads per Mala (1 Mala = {logBeadsPerMala} beads)
              </Text>
              <View style={styles.systemPickRow}>
                {[
                  { count: 21, label: '21 Beads', hindi: 'लघु (21)' },
                  { count: 56, label: '56 Beads', hindi: 'छप्पन (56)' },
                  { count: 108, label: '108 Beads', hindi: 'महामाला (108)' },
                ].map((s) => {
                  const isSys = logBeadsPerMala === s.count;
                  return (
                    <TouchableOpacity
                      key={s.count}
                      onPress={() => setLogBeadsPerMala(s.count)}
                      style={[
                        styles.systemPickBtn,
                        isSys
                          ? { backgroundColor: Colors.primary, borderColor: Colors.primary }
                          : { backgroundColor: theme.surfaceSubtle, borderColor: theme.border },
                      ]}
                    >
                      <Text
                        style={[
                          styles.systemPickBtnTitle,
                          { color: isSys ? '#FFFFFF' : theme.textPrimary },
                        ]}
                      >
                        {s.label}
                      </Text>
                      <Text
                        style={[
                          styles.systemPickBtnSub,
                          { color: isSys ? '#FFEDD5' : theme.textSecondary },
                        ]}
                      >
                        {s.hindi}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 3. Enter Mala Number */}
              <Text style={[styles.modalFieldLabel, { color: theme.textPrimary, marginTop: 14 }]}>
                3. Enter Mala Number
              </Text>
              <View style={styles.presetsRow}>
                {malaPresets.map((p) => (
                  <TouchableOpacity
                    key={p}
                    onPress={() => setLogMalaAmount(String(p))}
                    style={[
                      styles.presetChip,
                      logMalaAmount === String(p)
                        ? { backgroundColor: Colors.primary, borderColor: Colors.primary }
                        : { backgroundColor: theme.surfaceSubtle, borderColor: theme.border },
                    ]}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        { color: logMalaAmount === String(p) ? '#FFFFFF' : theme.textPrimary },
                      ]}
                    >
                      {p}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={[styles.inputBox, { borderColor: theme.border, backgroundColor: theme.surfaceSubtle }]}>
                <TouchableOpacity
                  onPress={() => {
                    const cur = parseInt(logMalaAmount, 10) || 1;
                    if (cur > 1) setLogMalaAmount(String(cur - 1));
                  }}
                  style={{ paddingHorizontal: 10, paddingVertical: 4 }}
                >
                  <Ionicons name="remove-circle-outline" size={24} color={Colors.primary} />
                </TouchableOpacity>
                <TextInput
                  style={[styles.textInput, { color: theme.textPrimary, textAlign: 'center', fontSize: 18, fontWeight: '800' }]}
                  keyboardType="number-pad"
                  value={logMalaAmount}
                  onChangeText={setLogMalaAmount}
                  placeholder="Enter Mala"
                  placeholderTextColor={theme.textMuted}
                />
                <TouchableOpacity
                  onPress={() => {
                    const cur = parseInt(logMalaAmount, 10) || 0;
                    setLogMalaAmount(String(cur + 1));
                  }}
                  style={{ paddingHorizontal: 10, paddingVertical: 4 }}
                >
                  <Ionicons name="add-circle-outline" size={24} color={Colors.primary} />
                </TouchableOpacity>
              </View>

              {/* 4. Comment / Note (Optional) */}
              <Text style={[styles.modalFieldLabel, { color: theme.textPrimary, marginTop: 14 }]}>
                4. Comment (Optional)
              </Text>
              <TextInput
                style={[
                  styles.noteInput,
                  { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.surfaceSubtle },
                ]}
                placeholder="Add a comment or mantra note..."
                placeholderTextColor={theme.textMuted}
                value={logNote}
                onChangeText={setLogNote}
              />

              {logError ? (
                <View
                  style={{
                    backgroundColor: '#FEF2F2',
                    borderColor: '#FCA5A5',
                    borderWidth: 1,
                    borderRadius: 10,
                    padding: 10,
                    marginTop: 14,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <Ionicons name="alert-circle" size={18} color="#DC2626" />
                  <Text style={{ color: '#991B1B', fontSize: 12, fontWeight: '600', flex: 1 }}>
                    {logError}
                  </Text>
                </View>
              ) : null}

              {/* Submit Save Button */}
              <TouchableOpacity
                onPress={handleSaveLogForDate}
                disabled={submittingLog}
                style={[styles.saveDateBtn, { backgroundColor: Colors.primary, marginTop: 18 }]}
                activeOpacity={0.88}
              >
                {submittingLog ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="checkmark-done" size={20} color="#FFFFFF" />
                    <Text style={styles.saveDateBtnText}>
                      Save {logMalaAmount || 0} Mala to Account
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ----------------- REMOVE MALA CONFIRMATION MODAL ----------------- */}
      <Modal visible={showRemoveModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, { backgroundColor: theme.surface, maxWidth: 380 }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderTitleBox}>
                <Ionicons name="warning-outline" size={22} color="#DC2626" />
                <View>
                  <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
                    Remove Mala
                  </Text>
                  <Text style={[styles.modalSub, { color: theme.textSecondary }]}>
                    {formatDisplayDate(selectedDate)}
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setShowRemoveModal(false)} style={styles.modalCloseBtn}>
                <Ionicons name="close" size={22} color={theme.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={{ padding: 16 }}>
              <Text style={{ fontSize: 13, color: theme.textSecondary, marginBottom: 10 }}>
                Current total: <Text style={{ fontWeight: '800', color: theme.textPrimary }}>{selectedDayData?.totalMalas || 0} Mala</Text> ({((selectedDayData?.totalMalas || 0) * 108).toLocaleString()} beads). How many Mala would you like to remove?
              </Text>

              <View style={[styles.inputBox, { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' }]}>
                <TouchableOpacity
                  onPress={() => {
                    const cur = parseInt(removeAmount, 10) || 1;
                    if (cur > 1) setRemoveAmount(String(cur - 1));
                  }}
                  style={{ paddingHorizontal: 10, paddingVertical: 4 }}
                >
                  <Ionicons name="remove-circle-outline" size={24} color="#DC2626" />
                </TouchableOpacity>
                <TextInput
                  style={[styles.textInput, { color: '#991B1B', textAlign: 'center', fontSize: 18, fontWeight: '800' }]}
                  keyboardType="number-pad"
                  value={removeAmount}
                  onChangeText={setRemoveAmount}
                  placeholder="1"
                  placeholderTextColor="#EF4444"
                />
                <TouchableOpacity
                  onPress={() => {
                    const max = selectedDayData?.totalMalas || 0;
                    const cur = parseInt(removeAmount, 10) || 0;
                    if (cur < max) setRemoveAmount(String(cur + 1));
                  }}
                  style={{ paddingHorizontal: 10, paddingVertical: 4 }}
                >
                  <Ionicons name="add-circle-outline" size={24} color="#DC2626" />
                </TouchableOpacity>
              </View>

              <Text style={{ fontSize: 12, color: theme.textSecondary, marginTop: 8, textAlign: 'center' }}>
                New total after removal:{' '}
                <Text style={{ fontWeight: '800', color: '#DC2626' }}>
                  {Math.max(0, (selectedDayData?.totalMalas || 0) - (parseInt(removeAmount, 10) || 0))} Mala (
                  {(Math.max(0, (selectedDayData?.totalMalas || 0) - (parseInt(removeAmount, 10) || 0)) * 108).toLocaleString()} beads)
                </Text>
              </Text>

              {removeError ? (
                <Text style={{ color: '#DC2626', fontSize: 12, fontWeight: '600', marginTop: 10, textAlign: 'center' }}>
                  {removeError}
                </Text>
              ) : null}

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                <TouchableOpacity
                  onPress={() => setShowRemoveModal(false)}
                  style={{
                    flex: 1,
                    paddingVertical: 12,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: theme.border,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ color: theme.textPrimary, fontWeight: '700' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleConfirmRemoveMala}
                  disabled={removing}
                  style={{
                    flex: 1,
                    paddingVertical: 12,
                    borderRadius: 12,
                    backgroundColor: '#DC2626',
                    alignItems: 'center',
                  }}
                >
                  {removing ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>Confirm Remove</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* ----------------- EDIT / CORRECT COUNT MODAL ----------------- */}
      <Modal visible={showEditModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, { backgroundColor: theme.surface, maxWidth: 380 }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderTitleBox}>
                <Ionicons name="create-outline" size={22} color={Colors.primary} />
                <View>
                  <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
                    Correct Mala Count
                  </Text>
                  <Text style={[styles.modalSub, { color: Colors.primary }]}>
                    {formatDisplayDate(selectedDate)}
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setShowEditModal(false)} style={styles.modalCloseBtn}>
                <Ionicons name="close" size={22} color={theme.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={{ padding: 16 }}>
              <Text style={{ fontSize: 13, color: theme.textSecondary, marginBottom: 10 }}>
                Enter the exact corrected total Mala count for this date. Beads will recalculate automatically (1 Mala = 108 beads).
              </Text>

              <View style={[styles.inputBox, { borderColor: Colors.primary, backgroundColor: theme.surfaceSubtle }]}>
                <TouchableOpacity
                  onPress={() => {
                    const cur = parseInt(editCountValue, 10) || 0;
                    if (cur > 0) setEditCountValue(String(cur - 1));
                  }}
                  style={{ paddingHorizontal: 10, paddingVertical: 4 }}
                >
                  <Ionicons name="remove-circle-outline" size={24} color={Colors.primary} />
                </TouchableOpacity>
                <TextInput
                  style={[styles.textInput, { color: theme.textPrimary, textAlign: 'center', fontSize: 20, fontWeight: '900' }]}
                  keyboardType="number-pad"
                  value={editCountValue}
                  onChangeText={setEditCountValue}
                  placeholder="0"
                  placeholderTextColor={theme.textMuted}
                />
                <TouchableOpacity
                  onPress={() => {
                    const cur = parseInt(editCountValue, 10) || 0;
                    setEditCountValue(String(cur + 1));
                  }}
                  style={{ paddingHorizontal: 10, paddingVertical: 4 }}
                >
                  <Ionicons name="add-circle-outline" size={24} color={Colors.primary} />
                </TouchableOpacity>
              </View>

              <Text style={{ fontSize: 13, color: Colors.primary, fontWeight: '800', marginTop: 10, textAlign: 'center' }}>
                = {((Math.max(0, parseInt(editCountValue, 10) || 0)) * 108).toLocaleString()} Total Beads
              </Text>

              {editError ? (
                <Text style={{ color: '#DC2626', fontSize: 12, fontWeight: '600', marginTop: 10, textAlign: 'center' }}>
                  {editError}
                </Text>
              ) : null}

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                <TouchableOpacity
                  onPress={() => setShowEditModal(false)}
                  style={{
                    flex: 1,
                    paddingVertical: 12,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: theme.border,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ color: theme.textPrimary, fontWeight: '700' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleSaveCorrectedCount}
                  disabled={editing}
                  style={{
                    flex: 1,
                    paddingVertical: 12,
                    borderRadius: 12,
                    backgroundColor: Colors.primary,
                    alignItems: 'center',
                  }}
                >
                  {editing ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>Save Correction</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* ----------------- EDIT SPECIFIC MALA SESSION MODAL ----------------- */}
      <Modal visible={Boolean(selectedSession)} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, { backgroundColor: theme.surface }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderTitleBox}>
                <Ionicons name="create-outline" size={22} color={Colors.primary} />
                <View>
                  <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
                    Edit Selected Mala
                  </Text>
                  <Text style={[styles.modalSub, { color: Colors.primary }]}>
                    {formatDisplayDate(selectedDate)}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setSelectedSession(null);
                  setShowSessDeleteConfirm(false);
                }}
                style={styles.modalCloseBtn}
              >
                <Ionicons name="close" size={22} color={theme.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll}>
              {/* 1. Mala Type */}
              <Text style={[styles.modalFieldLabel, { color: theme.textPrimary }]}>
                1. Mala Type
              </Text>
              <View style={styles.pocketsSelectGrid}>
                {MALA_POCKETS.map((pkt) => {
                  const isChosen = sessEditPocket === pkt.id;
                  return (
                    <TouchableOpacity
                      key={pkt.id}
                      onPress={() => setSessEditPocket(pkt.id)}
                      style={[
                        styles.pocketOptionCard,
                        {
                          backgroundColor: isChosen ? pkt.bgLight : theme.surfaceSubtle,
                          borderColor: isChosen ? pkt.color : theme.border,
                          borderWidth: isChosen ? 2 : 1,
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 16 }}>{pkt.symbol}</Text>
                      <View style={{ flex: 1, marginLeft: 6 }}>
                        <Text
                          style={[
                            styles.pocketOptionTitle,
                            { color: isChosen ? pkt.color : theme.textPrimary },
                          ]}
                          numberOfLines={1}
                        >
                          {pkt.title}
                        </Text>
                        <Text style={[styles.pocketOptionHindi, { color: theme.textSecondary }]}>
                          {pkt.hindiTitle}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 2. Beads per Mala */}
              <Text style={[styles.modalFieldLabel, { color: theme.textPrimary, marginTop: 14 }]}>
                2. Beads per Mala ({sessEditBeadsPerMala} beads)
              </Text>
              <View style={styles.systemPickRow}>
                {[
                  { count: 21, label: '21 Beads', hindi: 'लघु (21)' },
                  { count: 56, label: '56 Beads', hindi: 'छप्पन (56)' },
                  { count: 108, label: '108 Beads', hindi: 'महामाला (108)' },
                ].map((s) => {
                  const isSys = sessEditBeadsPerMala === s.count;
                  return (
                    <TouchableOpacity
                      key={s.count}
                      onPress={() => setSessEditBeadsPerMala(s.count)}
                      style={[
                        styles.systemPickBtn,
                        isSys
                          ? { backgroundColor: Colors.primary, borderColor: Colors.primary }
                          : { backgroundColor: theme.surfaceSubtle, borderColor: theme.border },
                      ]}
                    >
                      <Text
                        style={[
                          styles.systemPickBtnTitle,
                          { color: isSys ? '#FFFFFF' : theme.textPrimary },
                        ]}
                      >
                        {s.label}
                      </Text>
                      <Text
                        style={[
                          styles.systemPickBtnSub,
                          { color: isSys ? '#FFEDD5' : theme.textSecondary },
                        ]}
                      >
                        {s.hindi}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 3. Mala Number */}
              <Text style={[styles.modalFieldLabel, { color: theme.textPrimary, marginTop: 14 }]}>
                3. Mala Number
              </Text>
              <View style={[styles.inputBox, { borderColor: Colors.primary, backgroundColor: theme.surfaceSubtle }]}>
                <TouchableOpacity
                  onPress={() => {
                    const cur = parseInt(sessEditMalas, 10) || 0;
                    if (cur > 0) setSessEditMalas(String(cur - 1));
                  }}
                  style={{ paddingHorizontal: 10, paddingVertical: 4 }}
                >
                  <Ionicons name="remove-circle-outline" size={24} color={Colors.primary} />
                </TouchableOpacity>
                <TextInput
                  style={[styles.textInput, { color: theme.textPrimary, textAlign: 'center', fontSize: 20, fontWeight: '900' }]}
                  keyboardType="number-pad"
                  value={sessEditMalas}
                  onChangeText={setSessEditMalas}
                  placeholder="0"
                  placeholderTextColor={theme.textMuted}
                />
                <TouchableOpacity
                  onPress={() => {
                    const cur = parseInt(sessEditMalas, 10) || 0;
                    setSessEditMalas(String(cur + 1));
                  }}
                  style={{ paddingHorizontal: 10, paddingVertical: 4 }}
                >
                  <Ionicons name="add-circle-outline" size={24} color={Colors.primary} />
                </TouchableOpacity>
              </View>

              <Text style={{ fontSize: 13, color: Colors.primary, fontWeight: '800', marginTop: 8, textAlign: 'center' }}>
                = {((Math.max(0, parseInt(sessEditMalas, 10) || 0)) * sessEditBeadsPerMala).toLocaleString()} Beads
              </Text>

              {/* 4. Comment */}
              <Text style={[styles.modalFieldLabel, { color: theme.textPrimary, marginTop: 14 }]}>
                4. Comment (Optional)
              </Text>
              <TextInput
                style={[
                  styles.noteInput,
                  { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.surfaceSubtle },
                ]}
                placeholder="Add or edit comment..."
                placeholderTextColor={theme.textMuted}
                value={sessEditNote}
                onChangeText={setSessEditNote}
              />

              {sessEditError ? (
                <Text style={{ color: '#DC2626', fontSize: 12, fontWeight: '700', marginTop: 10, textAlign: 'center' }}>
                  {sessEditError}
                </Text>
              ) : null}

              {/* Save Button */}
              <TouchableOpacity
                onPress={handleSaveSessionEdit}
                disabled={sessSaving}
                style={[styles.saveDateBtn, { backgroundColor: Colors.primary, marginTop: 16 }]}
                activeOpacity={0.88}
              >
                {sessSaving ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="checkmark-done" size={20} color="#FFFFFF" />
                    <Text style={styles.saveDateBtnText}>Save Changes</Text>
                  </>
                )}
              </TouchableOpacity>

              {/* Delete Session with Confirmation */}
              {!showSessDeleteConfirm ? (
                <TouchableOpacity
                  onPress={() => setShowSessDeleteConfirm(true)}
                  disabled={sessSaving}
                  style={{
                    marginTop: 10,
                    paddingVertical: 11,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: '#FCA5A5',
                    backgroundColor: '#FEF2F2',
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  <Ionicons name="trash-outline" size={16} color="#DC2626" />
                  <Text style={{ color: '#DC2626', fontSize: 13, fontWeight: '800' }}>
                    Delete This Mala Entry
                  </Text>
                </TouchableOpacity>
              ) : (
                <View style={{ marginTop: 10, padding: 12, borderRadius: 12, backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FCA5A5' }}>
                  <Text style={{ color: '#991B1B', fontSize: 12, fontWeight: '700', textAlign: 'center', marginBottom: 8 }}>
                    Are you sure you want to delete this Mala entry?
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => setShowSessDeleteConfirm(false)}
                      style={{ flex: 1, paddingVertical: 9, borderRadius: 8, borderWidth: 1, borderColor: '#FCA5A5', alignItems: 'center', backgroundColor: '#FFFFFF' }}
                    >
                      <Text style={{ color: '#991B1B', fontWeight: '700', fontSize: 12 }}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={handleDeleteSelectedSession}
                      disabled={sessSaving}
                      style={{ flex: 1, paddingVertical: 9, borderRadius: 8, backgroundColor: '#DC2626', alignItems: 'center' }}
                    >
                      <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 12 }}>Confirm Delete</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    gap: 16,
  },
  headerCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  navBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthTitleBox: {
    alignItems: 'center',
  },
  monthTitleText: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  sanskritMonthSub: {
    fontSize: 11,
    color: Colors.accentGoldDark,
    fontWeight: '700',
    marginTop: 2,
  },
  quickJumpRow: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  todayJumpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
  },
  todayJumpText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.primary,
  },
  monthlyStatsBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 14,
  },
  monthStatItem: {
    alignItems: 'center',
    flex: 1,
  },
  monthStatNumber: {
    fontSize: 18,
    fontWeight: '900',
    color: Colors.primary,
  },
  monthStatLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  monthStatDivider: {
    width: 1,
    height: 24,
    backgroundColor: '#E5E7EB',
  },
  calendarCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
  },
  weekdaysRow: {
    flexDirection: 'row',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
  },
  weekdayText: {
    fontSize: 12,
    fontWeight: '700',
  },
  calendarLoadingBox: {
    padding: 32,
    alignItems: 'center',
    gap: 8,
  },
  loadingNotice: {
    fontSize: 12,
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingTop: 8,
  },
  dayCellEmpty: {
    width: `${100 / 7}%`,
    height: 52,
  },
  dayCell: {
    width: `${100 / 7}%`,
    height: 52,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 2,
    position: 'relative',
  },
  dayNumberText: {
    fontSize: 14,
    fontWeight: '600',
  },
  malaCountBadge: {
    backgroundColor: '#DCFCE7',
    borderColor: '#86EFAC',
    borderWidth: 1,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 8,
    marginTop: 2,
  },
  malaCountBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#15803D',
  },
  malaPlaceholderDot: {
    height: 14,
  },
  todayIndicatorBar: {
    position: 'absolute',
    bottom: 2,
    width: 14,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: Colors.primary,
  },
  detailCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  detailHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  detailDateTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  detailDateTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.primary,
  },
  detailDateTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  addMalaDateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  addMalaDateBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  dayStatsContainer: {
    gap: 10,
  },
  dayTotalBanner: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dayTotalLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dayTotalTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#166534',
  },
  dayTotalSub: {
    fontSize: 11,
    color: '#15803D',
    marginTop: 1,
  },
  pocketsBreakdownTitle: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 4,
  },
  pocketsMiniGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pocketPillItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  pocketPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  timelineTitle: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 4,
  },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  sessionTimeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  sessionTimeText: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '600',
  },
  sessionBeadsText: {
    fontSize: 13,
    fontWeight: '700',
  },
  sessionNoteText: {
    fontSize: 11,
    fontStyle: 'italic',
    marginTop: 1,
  },
  sessionPocketTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  sessionPocketTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: Colors.primary,
    textTransform: 'capitalize',
  },
  emptyDayNotice: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  emptyDayText: {
    fontSize: 14,
    fontWeight: '700',
  },
  emptyDaySub: {
    fontSize: 11,
    textAlign: 'center',
    marginTop: 4,
    paddingHorizontal: 20,
  },
  countOnLiveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    marginTop: 4,
  },
  countOnLiveBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },

  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalBox: {
    width: '100%',
    maxWidth: 500,
    maxHeight: '90%',
    borderRadius: 20,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  modalHeaderTitleBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  modalSub: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 1,
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalScroll: {
    paddingTop: 14,
    gap: 10,
  },
  modalFieldLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  presetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  systemPickRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 6,
  },
  systemPickBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  systemPickBtnTitle: {
    fontSize: 12,
    fontWeight: '800',
  },
  systemPickBtnSub: {
    fontSize: 10,
    fontWeight: '500',
    marginTop: 2,
  },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  textInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    padding: 0,
  },
  pocketsSelectGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pocketOptionCard: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderRadius: 10,
  },
  pocketOptionTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  pocketOptionHindi: {
    fontSize: 10,
  },
  noteInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
  },
  saveDateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
    marginTop: 10,
  },
  saveDateBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});
