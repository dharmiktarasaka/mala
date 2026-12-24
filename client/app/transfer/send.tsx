import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
  Modal,
  Platform,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../src/theme/colors';
import { Header } from '../../src/components/Header';
import { apiClient } from '../../src/api/client';
import { useAuthStore } from '../../src/store/authStore';
import { useThemeStore } from '../../src/store/themeStore';
import { TransferReceipt } from '../../src/types';
import { MALA_POCKETS, MalaPocketId } from '../../src/constants/malaTypes';

export default function SendMalaScreen() {
  const params = useLocalSearchParams<{ pocket?: string; recipient?: string }>();
  const { user, updateWalletBalance, updatePockets } = useAuthStore();
  const { mode, t } = useThemeStore();
  const theme = Colors[mode];

  const [selectedPocket, setSelectedPocket] = useState<string>(params.pocket || 'all');
  const [recipient, setRecipient] = useState(params.recipient || '');
  const [amount, setAmount] = useState('10');
  const [note, setNote] = useState('Sacred Sadhana Blessing 🙏');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Active pocket config if a specific pocket is selected
  const activePocketConfig = MALA_POCKETS.find((p) => p.id === selectedPocket);
  const totalBalance = user?.walletBalance ?? 0;
  const pocketBalance = activePocketConfig
    ? ((user?.pockets as any)?.[activePocketConfig.id] ?? 0)
    : totalBalance;
  const currentAvailable = selectedPocket === 'all' ? totalBalance : pocketBalance;

  // Verification & Confirmation state
  const [previewData, setPreviewData] = useState<any>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [receipt, setReceipt] = useState<TransferReceipt | null>(null);

  // Calendar Date Picker state (defaults to Today YYYY-MM-DD)
  const formatDateKey = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const todayDateObj = new Date();
  const todayStr = formatDateKey(todayDateObj);
  const yesterdayObj = new Date(todayDateObj);
  yesterdayObj.setDate(yesterdayObj.getDate() - 1);
  const yesterdayStr = formatDateKey(yesterdayObj);

  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [showCalendarPicker, setShowCalendarPicker] = useState(false);
  const [calYear, setCalYear] = useState(todayDateObj.getFullYear());
  const [calMonth, setCalMonth] = useState(todayDateObj.getMonth());

  const formatDisplayDate = (dateStr: string) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const formatted = dt.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    if (dateStr === todayStr) return `${formatted} (Today)`;
    if (dateStr === yesterdayStr) return `${formatted} (Yesterday)`;
    return formatted;
  };

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  const handlePrevMonth = () => {
    if (calMonth === 0) {
      setCalMonth(11);
      setCalYear((y) => y - 1);
    } else {
      setCalMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (calMonth === 11) {
      setCalMonth(0);
      setCalYear((y) => y + 1);
    } else {
      setCalMonth((m) => m + 1);
    }
  };

  const buildCalendarCells = () => {
    const firstDayOfMonth = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; dateStr?: string }> = [];
    for (let i = 0; i < firstDayOfMonth; i++) {
      cells.push({ day: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, dateStr });
    }
    return cells;
  };

  const quickAmounts = [5, 10, 21, 51, 108];

  const fetchLiveBalance = async () => {
    try {
      const res: any = await apiClient.get('/wallet/dashboard');
      if (res.data?.balance !== undefined) {
        updateWalletBalance(res.data.balance);
      }
      if (res.data?.pockets) {
        updatePockets(res.data.pockets);
      }
    } catch {}
  };

  React.useEffect(() => {
    fetchLiveBalance();
  }, []);

  const handleVerifyRecipient = async () => {
    setErrorMessage(null);
    const cleanRecipient = recipient.replace(/^[#@]/, '').trim();
    const parsedAmount = parseInt(amount, 10);

    if (!cleanRecipient) {
      setErrorMessage('Please enter recipient Devotee Number, username, or devotee name');
      return;
    }
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      setErrorMessage('Please enter a valid whole number of Mala');
      return;
    }

    if (parsedAmount > currentAvailable) {
      const label = activePocketConfig ? `${activePocketConfig.title} Pocket` : 'Total Balance';
      const msg = `Insufficient Balance in ${label}: You have ${currentAvailable} Mala available, but tried to send ${parsedAmount} Mala.`;
      setErrorMessage(msg);
      Alert.alert('Insufficient Balance', msg);
      return;
    }

    setLoading(true);
    try {
      const res: any = await apiClient.post('/wallet/verify-recipient', {
        identifier: cleanRecipient,
        amount: parsedAmount,
        pocket: selectedPocket === 'all' ? undefined : selectedPocket,
      });

      if (!res.data.canAfford) {
        const msg = `Insufficient Balance: You have ${res.data.currentBalance} Mala available, but tried to send ${parsedAmount} Mala.`;
        setErrorMessage(msg);
        Alert.alert('Insufficient Balance', msg);
        return;
      }

      setPreviewData(res.data);
      setShowConfirmModal(true);
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Devotee verification failed';
      setErrorMessage(msg);
      Alert.alert('Verification Notice', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleExecuteTransfer = async () => {
    setShowConfirmModal(false);
    setLoading(true);
    setErrorMessage(null);

    try {
      const cleanRecipient = recipient.replace(/^[#@]/, '').trim();
      const idempotencyKey = `tx-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const res: any = await apiClient.post('/wallet/transfer', {
        recipientIdentifier: cleanRecipient,
        amount: parseInt(amount, 10),
        note: note.trim() || undefined,
        pocket: selectedPocket === 'all' ? undefined : selectedPocket,
        targetDate: selectedDate,
        idempotencyKey,
      });

      const receiptData: TransferReceipt = res.data;
      setReceipt(receiptData);

      // Update local wallet balance and pockets state
      updateWalletBalance(receiptData.sender.remainingBalance);
      if (receiptData.sender.pockets) {
        updatePockets(receiptData.sender.pockets);
      }
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Transfer failed';
      setErrorMessage(msg);
      Alert.alert('Transfer Error', msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <Header
        title="Send Mala Offering"
        showBack
        fallbackRoute="/(tabs)/wallet"
        onBack={() => {
          if (Platform.OS === 'web' && typeof window !== 'undefined' && window.history && window.history.length > 1) {
            window.history.back();
          } else if (router.canGoBack()) {
            router.back();
          } else {
            router.replace('/(tabs)/wallet');
          }
        }}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Available Balance Reminder Card with Pocket indicator */}
        <View style={[styles.balanceCard, { backgroundColor: activePocketConfig ? activePocketConfig.bgLight : theme.surface, borderColor: activePocketConfig ? activePocketConfig.borderColor : theme.border }]}>
          <View style={styles.balanceCardRow}>
            <View>
              <Text style={[styles.balanceLabel, { color: theme.textSecondary }]}>
                {activePocketConfig ? `Transferable from ${activePocketConfig.title}` : 'Your Total Transferable Mala Balance'}
              </Text>
              <Text style={[styles.balanceAmount, { color: activePocketConfig ? activePocketConfig.color : Colors.primary }]}>
                {currentAvailable} <Text style={{ fontSize: 14 }}>Mala</Text>
              </Text>
            </View>
            <Text style={{ fontSize: 32 }}>{activePocketConfig ? activePocketConfig.symbol : '🕉️'}</Text>
          </View>
          {currentAvailable === 0 && (
            <TouchableOpacity
              onPress={() => router.push('/(tabs)/counter')}
              style={{
                marginTop: 10,
                paddingVertical: 8,
                paddingHorizontal: 12,
                backgroundColor: '#FFF7ED',
                borderRadius: 8,
                borderWidth: 1,
                borderColor: '#FFEDD5',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Text style={{ fontSize: 12, color: Colors.primaryDark, fontWeight: '600' }}>
                💡 Earn Mala by completing 108 beads on the Counter
              </Text>
              <Text style={{ fontSize: 12, color: Colors.primary, fontWeight: '700' }}>Chant ➔</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Real-time Inline Error Banner */}
        {errorMessage ? (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle" size={18} color="#DC2626" />
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        {/* Input Form */}
        <View style={styles.form}>
          {/* Pocket Selector Section */}
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: theme.textPrimary }]}>
              Offer From Sacred Mala Pocket
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pocketsChipsRow}>
              {/* All / Auto option */}
              <TouchableOpacity
                onPress={() => setSelectedPocket('all')}
                style={[
                  styles.pocketSelectChip,
                  selectedPocket === 'all'
                    ? { backgroundColor: Colors.primary, borderColor: Colors.primary }
                    : { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <Text style={{ fontSize: 14 }}>✨</Text>
                <Text
                  style={[
                    styles.pocketSelectChipText,
                    { color: selectedPocket === 'all' ? '#FFFFFF' : theme.textPrimary },
                  ]}
                >
                  All ({totalBalance})
                </Text>
              </TouchableOpacity>

              {MALA_POCKETS.map((pkt) => {
                const isSel = selectedPocket === pkt.id;
                const cnt = (user?.pockets as any)?.[pkt.id] ?? 0;
                return (
                  <TouchableOpacity
                    key={pkt.id}
                    onPress={() => setSelectedPocket(pkt.id)}
                    style={[
                      styles.pocketSelectChip,
                      isSel
                        ? { backgroundColor: pkt.color, borderColor: pkt.color }
                        : { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <Text style={{ fontSize: 14 }}>{pkt.symbol}</Text>
                    <Text
                      style={[
                        styles.pocketSelectChipText,
                        { color: isSel ? '#FFFFFF' : theme.textPrimary },
                      ]}
                    >
                      {pkt.title} ({cnt})
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: theme.textPrimary }]}>
              Recipient Devotee (Devotee Number, Username or Devotee Name) *
            </Text>
            <View style={[styles.inputWrapper, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Ionicons name="person-outline" size={18} color="#9CA3AF" style={styles.inputIcon} />
              <TextInput
                style={[styles.input, { color: theme.textPrimary }]}
                placeholder="Enter Devotee Number (e.g. 108429), username or name"
                placeholderTextColor={theme.textMuted}
                value={recipient}
                onChangeText={setRecipient}
                autoCapitalize="none"
              />
            </View>
            <Text style={styles.helperText}>
              🌟 You can send to any registered devotee or offer to any spiritual devotee name directly.
            </Text>
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: theme.textPrimary }]}>
              Number of Mala to Transfer *
            </Text>
            <View style={[styles.inputWrapper, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={styles.malaSymbol}>{activePocketConfig ? activePocketConfig.symbol : '🕉️'}</Text>
              <TextInput
                style={[styles.input, { color: theme.textPrimary, fontWeight: '700' }]}
                keyboardType="number-pad"
                value={amount}
                onChangeText={setAmount}
              />
            </View>

            {/* Quick Amount Selector Chips */}
            <View style={styles.chipsRow}>
              {quickAmounts.map((q) => (
                <TouchableOpacity
                  key={q}
                  onPress={() => setAmount(String(q))}
                  style={[
                    styles.amountChip,
                    amount === String(q)
                      ? { backgroundColor: activePocketConfig ? activePocketConfig.color : Colors.primary }
                      : { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: amount === String(q) ? '#FFFFFF' : theme.textPrimary },
                    ]}
                  >
                    {q} Mala
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Calendar Date Selector for Recipient's Sadhana Day */}
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: theme.textPrimary }]}>
              Select Calendar Date (Recipient's Sadhana Day) *
            </Text>
            <TouchableOpacity
              onPress={() => setShowCalendarPicker((prev) => !prev)}
              style={[
                styles.inputWrapper,
                {
                  backgroundColor: theme.surface,
                  borderColor: showCalendarPicker
                    ? activePocketConfig
                      ? activePocketConfig.color
                      : Colors.primary
                    : theme.border,
                  justifyContent: 'space-between',
                },
              ]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                <Ionicons
                  name="calendar-outline"
                  size={18}
                  color={activePocketConfig ? activePocketConfig.color : Colors.primary}
                  style={styles.inputIcon}
                />
                <Text style={{ fontSize: 14, fontWeight: '700', color: theme.textPrimary }}>
                  {formatDisplayDate(selectedDate)}
                </Text>
              </View>
              <Ionicons
                name={showCalendarPicker ? 'chevron-up' : 'chevron-down'}
                size={18}
                color={theme.textSecondary}
              />
            </TouchableOpacity>

            <View style={styles.chipsRow}>
              <TouchableOpacity
                onPress={() => {
                  setSelectedDate(todayStr);
                  setCalYear(todayDateObj.getFullYear());
                  setCalMonth(todayDateObj.getMonth());
                }}
                style={[
                  styles.amountChip,
                  selectedDate === todayStr
                    ? { backgroundColor: activePocketConfig ? activePocketConfig.color : Colors.primary }
                    : { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: selectedDate === todayStr ? '#FFFFFF' : theme.textPrimary },
                  ]}
                >
                  Today
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setSelectedDate(yesterdayStr);
                  setCalYear(yesterdayObj.getFullYear());
                  setCalMonth(yesterdayObj.getMonth());
                }}
                style={[
                  styles.amountChip,
                  selectedDate === yesterdayStr
                    ? { backgroundColor: activePocketConfig ? activePocketConfig.color : Colors.primary }
                    : { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: selectedDate === yesterdayStr ? '#FFFFFF' : theme.textPrimary },
                  ]}
                >
                  Yesterday
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setShowCalendarPicker((prev) => !prev)}
                style={[
                  styles.amountChip,
                  showCalendarPicker
                    ? { backgroundColor: activePocketConfig ? activePocketConfig.color : Colors.primary }
                    : { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: showCalendarPicker ? '#FFFFFF' : theme.textPrimary },
                  ]}
                >
                  📅 {showCalendarPicker ? 'Hide Calendar' : 'Pick Date'}
                </Text>
              </TouchableOpacity>
            </View>

            {showCalendarPicker && (
              <View
                style={[
                  styles.calendarCard,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <View style={styles.calendarHeader}>
                  <TouchableOpacity onPress={handlePrevMonth} style={styles.calNavBtn}>
                    <Ionicons name="chevron-back" size={18} color={theme.textPrimary} />
                  </TouchableOpacity>
                  <Text style={[styles.calMonthTitle, { color: theme.textPrimary }]}>
                    {monthNames[calMonth]} {calYear}
                  </Text>
                  <TouchableOpacity onPress={handleNextMonth} style={styles.calNavBtn}>
                    <Ionicons name="chevron-forward" size={18} color={theme.textPrimary} />
                  </TouchableOpacity>
                </View>

                <View style={styles.calWeekRow}>
                  {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((w) => (
                    <Text key={w} style={[styles.calWeekDay, { color: theme.textSecondary }]}>
                      {w}
                    </Text>
                  ))}
                </View>

                <View style={styles.calGrid}>
                  {buildCalendarCells().map((cell, idx) => {
                    if (!cell.day || !cell.dateStr) {
                      return <View key={`empty-${idx}`} style={styles.calDayCell} />;
                    }
                    const isSelected = cell.dateStr === selectedDate;
                    const isToday = cell.dateStr === todayStr;
                    const accent = activePocketConfig ? activePocketConfig.color : Colors.primary;
                    return (
                      <TouchableOpacity
                        key={cell.dateStr}
                        onPress={() => {
                          setSelectedDate(cell.dateStr!);
                          setShowCalendarPicker(false);
                        }}
                        style={[
                          styles.calDayCell,
                          isSelected && { backgroundColor: accent, borderRadius: 10 },
                          !isSelected && isToday && { borderWidth: 1, borderColor: accent, borderRadius: 10 },
                        ]}
                      >
                        <Text
                          style={[
                            styles.calDayText,
                            { color: isSelected ? '#FFFFFF' : theme.textPrimary },
                            isSelected && { fontWeight: '800' },
                          ]}
                        >
                          {cell.day}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            <Text style={styles.helperText}>
              📅 The transferred Mala will be added directly to the recipient&apos;s calendar on {selectedDate}.
            </Text>
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: theme.textPrimary }]}>
              Spiritual Note / Blessing (Optional)
            </Text>
            <View style={[styles.inputWrapper, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Ionicons name="sparkles-outline" size={18} color="#9CA3AF" style={styles.inputIcon} />
              <TextInput
                style={[styles.input, { color: theme.textPrimary }]}
                placeholder="Add a spiritual note or blessing (optional)"
                placeholderTextColor={theme.textMuted}
                value={note}
                onChangeText={setNote}
              />
            </View>
          </View>

          <TouchableOpacity
            onPress={handleVerifyRecipient}
            disabled={loading}
            style={[
              styles.verifyBtn,
              activePocketConfig && { backgroundColor: activePocketConfig.color },
              loading && { opacity: 0.7 },
            ]}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Text style={styles.verifyBtnText}>Verify & Review Transfer</Text>
                <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Confirmation Dialog */}
      <Modal visible={showConfirmModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.surface }]}>
            <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
              Confirm Mala Transfer
            </Text>
            <Text style={[styles.modalSub, { color: theme.textSecondary }]}>
              Please verify recipient and remaining balance details
            </Text>

            {previewData && (
              <View style={[styles.previewCard, { backgroundColor: theme.surfaceSubtle, borderColor: theme.border }]}>
                <View style={styles.recipientRow}>
                  <View style={[styles.recipientAvatar, previewData.recipient.isExternal && { backgroundColor: '#F59E0B' }]}>
                    <Text style={styles.recipientAvatarText}>
                      {previewData.recipient.isExternal ? '🙏' : (previewData.recipient.displayName?.[0]?.toUpperCase() || '🕉️')}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.recipientName, { color: theme.textPrimary }]}>
                      {previewData.recipient.displayName}
                    </Text>
                    {previewData.recipient.isExternal ? (
                      <Text style={[styles.recipientUsername, { color: '#D97706' }]}>
                        🌟 Universal Devotee Offering (Recorded in History)
                      </Text>
                    ) : (
                      <Text style={[styles.recipientUsername, { color: Colors.primary }]}>
                        @{previewData.recipient.username}
                        {previewData.recipient.devoteeId && ` • ID: #${previewData.recipient.devoteeId}`}
                      </Text>
                    )}
                  </View>
                </View>

                <View style={styles.divider} />

                {activePocketConfig && (
                  <View style={styles.previewDetailRow}>
                    <Text style={[styles.previewDetailLabel, { color: theme.textSecondary }]}>
                      Source Pocket:
                    </Text>
                    <Text style={[styles.previewDetailVal, { color: activePocketConfig.color }]}>
                      {activePocketConfig.symbol} {activePocketConfig.title}
                    </Text>
                  </View>
                )}

                <View style={styles.previewDetailRow}>
                  <Text style={[styles.previewDetailLabel, { color: theme.textSecondary }]}>
                    Transfer Amount:
                  </Text>
                  <Text style={[styles.previewDetailVal, { color: Colors.primary }]}>
                    {previewData.transferAmount} Mala
                  </Text>
                </View>

                <View style={styles.previewDetailRow}>
                  <Text style={[styles.previewDetailLabel, { color: theme.textSecondary }]}>
                    Target Calendar Date:
                  </Text>
                  <Text style={[styles.previewDetailVal, { color: Colors.primary }]}>
                    {formatDisplayDate(selectedDate)}
                  </Text>
                </View>

                <View style={styles.previewDetailRow}>
                  <Text style={[styles.previewDetailLabel, { color: theme.textSecondary }]}>
                    Current Available:
                  </Text>
                  <Text style={[styles.previewDetailVal, { color: theme.textPrimary }]}>
                    {currentAvailable} Mala
                  </Text>
                </View>

                <View style={styles.previewDetailRow}>
                  <Text style={[styles.previewDetailLabel, { color: theme.textSecondary }]}>
                    Balance After Transfer:
                  </Text>
                  <Text style={[styles.previewDetailVal, { color: Colors.accentGoldDark }]}>
                    {Math.max(0, currentAvailable - previewData.transferAmount)} Mala
                  </Text>
                </View>
              </View>
            )}

            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={() => setShowConfirmModal(false)}
                style={[styles.modalBtn, styles.cancelBtn]}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleExecuteTransfer}
                style={[
                  styles.modalBtn,
                  styles.confirmBtn,
                  activePocketConfig && { backgroundColor: activePocketConfig.color },
                ]}
              >
                <Text style={styles.confirmBtnText}>Confirm Transfer</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Transaction Receipt Dialog */}
      <Modal visible={!!receipt} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.surface }]}>
            <View style={styles.successIconBadge}>
              <Ionicons name="checkmark-done" size={36} color="#FFFFFF" />
            </View>

            <Text style={[styles.modalTitle, { color: theme.textPrimary, textAlign: 'center', marginTop: 12 }]}>
              {t('transferSuccess')}
            </Text>
            <Text style={[styles.modalSub, { color: theme.textSecondary, textAlign: 'center' }]}>
              {receipt?.recipient?.isExternal
                ? 'Spiritual offering recorded permanently in your ledger history.'
                : 'Double-entry ledger transaction completed atomically.'}
            </Text>

            {receipt && (
              <View style={[styles.receiptBox, { backgroundColor: theme.surfaceSubtle, borderColor: theme.border }]}>
                <View style={styles.receiptLine}>
                  <Text style={styles.receiptKey}>Transaction ID:</Text>
                  <Text style={styles.receiptValue} numberOfLines={1}>{receipt.receiptId}</Text>
                </View>
                <View style={styles.receiptLine}>
                  <Text style={styles.receiptKey}>Amount Sent:</Text>
                  <Text style={[styles.receiptValue, { color: Colors.success, fontWeight: '800' }]}>
                    {receipt.amount} Mala
                  </Text>
                </View>
                {receipt.pocket && (
                  <View style={styles.receiptLine}>
                    <Text style={styles.receiptKey}>Pocket:</Text>
                    <Text style={styles.receiptValue}>{receipt.pocket}</Text>
                  </View>
                )}
                {receipt.targetDate && (
                  <View style={styles.receiptLine}>
                    <Text style={styles.receiptKey}>Calendar Date:</Text>
                    <Text style={styles.receiptValue}>{receipt.targetDate}</Text>
                  </View>
                )}
                <View style={styles.receiptLine}>
                  <Text style={styles.receiptKey}>Recipient:</Text>
                  <Text style={styles.receiptValue}>
                    {receipt.recipient?.isExternal
                      ? `${receipt.recipient.displayName || receipt.recipient.username} (Universal Offering)`
                      : `@${receipt.recipient.username}`}
                  </Text>
                </View>
                <View style={styles.receiptLine}>
                  <Text style={styles.receiptKey}>Your New Balance:</Text>
                  <Text style={[styles.receiptValue, { color: Colors.primary, fontWeight: '800' }]}>
                    {receipt.sender.remainingBalance} Mala
                  </Text>
                </View>
              </View>
            )}

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
              <TouchableOpacity
                onPress={() => {
                  setReceipt(null);
                  router.replace('/(tabs)/profile');
                }}
                style={[styles.doneBtn, { flex: 1, backgroundColor: Colors.primary }]}
              >
                <Text style={styles.doneBtnText}>View on Profile</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setReceipt(null);
                  router.replace('/(tabs)/wallet');
                }}
                style={[styles.doneBtn, { flex: 1, backgroundColor: '#4B5563' }]}
              >
                <Text style={styles.doneBtnText}>View in Wallet</Text>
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
    maxWidth: 580,
    width: '100%',
    alignSelf: 'center',
  },
  balanceCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 20,
  },
  balanceCardRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
  },
  balanceLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  balanceAmount: {
    fontSize: 28,
    fontWeight: '800',
    marginTop: 4,
  },
  pocketsChipsRow: {
    gap: 8,
    paddingVertical: 4,
  },
  pocketSelectChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    gap: 6,
  },
  pocketSelectChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  helperText: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 2,
    lineHeight: 15,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  errorText: {
    flex: 1,
    color: '#B91C1C',
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  form: {
    gap: 16,
  },
  inputGroup: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 48,
  },
  inputIcon: {
    marginRight: 8,
  },
  malaSymbol: {
    fontSize: 18,
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
    backgroundColor: 'transparent',
    borderWidth: 0,
    ...(Platform.OS === 'web'
      ? ({
          outlineStyle: 'none',
          outlineWidth: 0,
          outline: 'none',
          boxShadow: 'none',
        } as any)
      : {}),
  },
  chipsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  amountChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  verifyBtn: {
    backgroundColor: Colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 52,
    borderRadius: 14,
    gap: 8,
    marginTop: 12,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  verifyBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalContent: {
    borderRadius: 24,
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 10,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  modalSub: {
    fontSize: 12,
    marginTop: 2,
    marginBottom: 16,
  },
  previewCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginVertical: 8,
  },
  recipientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  recipientAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.secondary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.accentGold,
  },
  recipientAvatarText: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.primaryDark,
  },
  recipientName: {
    fontSize: 15,
    fontWeight: '700',
  },
  recipientUsername: {
    fontSize: 12,
    fontWeight: '600',
  },
  divider: {
    height: 1,
    backgroundColor: '#EBE5DC',
    marginVertical: 12,
  },
  previewDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 4,
  },
  previewDetailLabel: {
    fontSize: 13,
  },
  previewDetailVal: {
    fontSize: 14,
    fontWeight: '800',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
  },
  modalBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtn: {
    backgroundColor: '#F3F4F6',
  },
  cancelBtnText: {
    color: '#374151',
    fontWeight: '700',
  },
  confirmBtn: {
    backgroundColor: Colors.primary,
  },
  confirmBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  successIconBadge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.success,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
  receiptBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginVertical: 14,
    gap: 8,
  },
  receiptLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  receiptKey: {
    fontSize: 12,
    color: '#6B7280',
  },
  receiptValue: {
    fontSize: 12,
    fontWeight: '600',
    maxWidth: '60%',
  },
  doneBtn: {
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  doneBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  calendarCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    marginTop: 8,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  calNavBtn: {
    padding: 6,
    borderRadius: 8,
  },
  calMonthTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  calWeekRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  calWeekDay: {
    width: '14.28%',
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
  },
  calGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calDayCell: {
    width: '14.28%',
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 2,
  },
  calDayText: {
    fontSize: 13,
    fontWeight: '600',
  },
});

