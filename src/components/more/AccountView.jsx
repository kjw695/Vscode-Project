import React, { useState, useEffect, useRef } from 'react';
import { showToast } from '../../utils/toast';
import { triggerHaptic } from '../../utils/haptics';
import { ChevronLeft, ChevronDown, ChevronUp, UserX, AlertCircle, Cloud, LogOut, Eye, EyeOff, FileText, ArrowRight } from 'lucide-react';
import LoginPage from '../auth/LoginPage';
import GuestLedgerImportView from './GuestLedgerImportView';
import { clearDailyInspectionLocalRecords } from '../../services/dailyInspectionService';
import { clearDailyInspectionReminder } from '../../services/dailyInspectionReminderService';
import { getCampReturnNumberingStoragePrefix } from '../../services/campReturnNumberingService';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabaseClient';
import { FunctionRegion } from '@supabase/supabase-js'; 
import RegionCampModal from '../common/RegionCampModal';
import { useDelivery } from '../../contexts/DeliveryContext';
import {
    getUnclassifiedLegacyData,
    getUnclassifiedLegacySettings,
    importUnclassifiedLegacyDataToAccount,
    keepUnclassifiedLegacyDataOnDevice,
    getDeviceArchivedLegacyData,
    getDeviceArchivedLegacySettings,
    cleanupAccountLegacyData,
} from '../../utils/migration';
import { getAvailableGuestEntries, isGuestLedgerImportCardHidden, setGuestLedgerImportCardHidden } from '../../utils/guestLedgerImport';
import { removeDeliveryEntriesForOwner } from '../../utils/accountDataStorage';
import { flushPendingIndexedDbWrites } from '../../utils/indexedDbStorage';

const maskName = (name) => {
    if (!name) return '-';
    if (name.length <= 2) return name.charAt(0) + '*';
    return name.charAt(0) + '*'.repeat(name.length - 2) + name.slice(-1);
};

const maskPhone = (phone) => {
    if (!phone) return '-';
    const cleanNumber = phone.replace(/[^0-9]/g, '');
    if (cleanNumber.length === 11) return cleanNumber.replace(/(\d{3})(\d{4})(\d{4})/, '$1-****-$3');
    if (cleanNumber.length === 10) return cleanNumber.replace(/(\d{3})(\d{3})(\d{4})/, '$1-***-$3');
    return phone;
};

const maskVehicle = (vehicle) => {
    if (!vehicle || vehicle.length < 4) return '-';
    return vehicle.slice(0, -4) + '****'; 
};

function AccountView({ onBack, isDarkMode, autoEdit = false }) {
  const [showLogin, setShowLogin] = useState(false);
  const [showGuestLedgerImport, setShowGuestLedgerImport] = useState(false);
  const [guestEntryCount, setGuestEntryCount] = useState(0);
  const [isGuestLedgerCardHidden, setIsGuestLedgerCardHidden] = useState(false);
  const [isGuestLedgerDetailsExpanded, setIsGuestLedgerDetailsExpanded] = useState(false);
  const {
    isLoggedIn, user, profile, refreshProfile, signOut, isAuthLoading
  } = useAuth();
  const { pendingSyncCount, syncPendingData, isDataLoaded } = useDelivery();
  const [unclassifiedCount, setUnclassifiedCount] = useState(0);
  const [hasUnclassifiedSettings, setHasUnclassifiedSettings] = useState(false);
  const [deviceArchiveEntries, setDeviceArchiveEntries] = useState([]);
  const [hasDeviceArchiveSettings, setHasDeviceArchiveSettings] = useState(false);
  const [showDeviceArchive, setShowDeviceArchive] = useState(false);
  const [isSyncingPending, setIsSyncingPending] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const [showLogoutOptions, setShowLogoutOptions] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [showFinalDeleteConfirmation, setShowFinalDeleteConfirmation] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState('');

  const [isEditing, setIsEditing] = useState(autoEdit);
  const [isSaving, setIsSaving] = useState(false);
  const [showUnmasked, setShowUnmasked] = useState(false);

  const headerRef = useRef(null);

  const refreshDeviceArchive = () => {
      setDeviceArchiveEntries(getDeviceArchivedLegacyData());
      setHasDeviceArchiveSettings(!!getDeviceArchivedLegacySettings());
  };

  const [formData, setFormData] = useState({
      full_name: '',
      username: '',
      phone_number: '',
      birth_date: '',
      gender: '',
      region: '',
      vehicle_number: '',
      transport_company_name: ''
  });
  const [isRegionModalOpen, setIsRegionModalOpen] = useState(false);

  useEffect(() => {
      if (profile) {
          setFormData({
              full_name: profile.full_name || profile.display_name || user?.user_metadata?.full_name || user?.user_metadata?.name || '',
              username: profile.username || '',
              phone_number: profile.phone_number || '',
              birth_date: profile.birth_date || '',
              gender: profile.gender || '',
              region: profile.region || '',
              vehicle_number: profile.vehicle_number || '',
              transport_company_name: profile.transport_company_name || ''
          });
      }
  }, [profile, user]);

  useEffect(() => {
      if (!isLoggedIn || !user?.id) {
          setIsGuestLedgerCardHidden(false);
          return undefined;
      }
      const refreshVisibility = (event) => {
          if (event?.detail?.userId && event.detail.userId !== user.id) return;
          setIsGuestLedgerCardHidden(isGuestLedgerImportCardHidden(user.id));
      };
      refreshVisibility();
      window.addEventListener('storage', refreshVisibility);
      window.addEventListener('deliverytracker:guest-ledger-visibility-changed', refreshVisibility);
      return () => {
          window.removeEventListener('storage', refreshVisibility);
          window.removeEventListener('deliverytracker:guest-ledger-visibility-changed', refreshVisibility);
      };
  }, [user?.id, isLoggedIn]);

  useEffect(() => {
      if (isAuthLoading || !isLoggedIn || !user?.id) {
          setGuestEntryCount(0);
          return undefined;
      }
      const refreshGuestCount = () => {
          setGuestEntryCount(getAvailableGuestEntries(user.id).length);
      };
      refreshGuestCount();
      window.addEventListener('storage', refreshGuestCount);
      window.addEventListener('deliverytracker:guest-ledger-updated', refreshGuestCount);
      return () => {
          window.removeEventListener('storage', refreshGuestCount);
          window.removeEventListener('deliverytracker:guest-ledger-updated', refreshGuestCount);
      };
  }, [user?.id, isLoggedIn, isAuthLoading]);

  useEffect(() => {
      if (isAuthLoading) return undefined;
      const reviewOwnerId = isLoggedIn && user?.id ? user.id : 'device';
      const refreshLegacyCount = (event) => {
          if (!event?.detail?.userId || event.detail.userId === reviewOwnerId || event.detail.userId === 'device') {
              setUnclassifiedCount(getUnclassifiedLegacyData(reviewOwnerId).length);
              setHasUnclassifiedSettings(!!getUnclassifiedLegacySettings(reviewOwnerId));
          }
          refreshDeviceArchive();
      };
      refreshLegacyCount();
      window.addEventListener('deliverytracker:legacy-data-prepared', refreshLegacyCount);
      window.addEventListener('deliverytracker:device-archive-updated', refreshLegacyCount);
      return () => {
          window.removeEventListener('deliverytracker:legacy-data-prepared', refreshLegacyCount);
          window.removeEventListener('deliverytracker:device-archive-updated', refreshLegacyCount);
      };
  }, [user?.id, isLoggedIn, isAuthLoading]);

  // Profile-required redirects open this view directly in edit mode.
  useEffect(() => {
      if (autoEdit) setIsEditing(true);
  }, [autoEdit]);

  const handleChange = (e) => {
      const { name, value } = e.target;
      const nextValue = name === 'username'
          ? value.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20)
          : value;
      setFormData(prev => ({ ...prev, [name]: nextValue }));
  };

  const handleDateChange = (e, part) => {
      let val = e.target.value.replace(/[^0-9]/g, ''); 
      const parts = (formData.birth_date || '').split('-');
      let y = parts[0] || '', m = parts[1] || '', d = parts[2] || '';

      if (part === 'year') {
          y = val.slice(0, 4);
          if (val.length === 4) document.getElementById('bMonth').focus(); 
      } else if (part === 'month') {
          m = val.slice(0, 2);
          if (val.length === 2) document.getElementById('bDay').focus();   
      } else if (part === 'day') {
          d = val.slice(0, 2);
      }

      let newDate = `${y}-${m}-${d}`;
      if (!y && !m && !d) newDate = ''; 
      setFormData(prev => ({ ...prev, birth_date: newDate }));
  };

  const handlePhoneChange = (e, part) => {
      let val = e.target.value.replace(/[^0-9]/g, ''); 
      const parts = (formData.phone_number || '').split('-');
      let p1 = parts[0] || '', p2 = parts[1] || '', p3 = parts[2] || '';

      if (part === 'p1') {
          p1 = val.slice(0, 3);
          if (val.length === 3) document.getElementById('p2').focus(); 
      } else if (part === 'p2') {
          p2 = val.slice(0, 4);
          if (val.length === 4) document.getElementById('p3').focus();   
      } else if (part === 'p3') {
          p3 = val.slice(0, 4);
      }

      let newPhone = `${p1}-${p2}-${p3}`;
      if (!p1 && !p2 && !p3) newPhone = ''; 
      setFormData(prev => ({ ...prev, phone_number: newPhone }));
  };

const handleEditClick = () => {
      // ✨ 수정 2: 로그인 안 되어 있으면 팝업만 띄우고 그 자리에 머물기
      if (!isLoggedIn || !user) {
          alert("내 정보를 수정하려면 먼저 로그인을 해주세요.");
          // setShowLogin(true); 👈 이 줄을 삭제했습니다!
          return;
      }

      setIsEditing(true);
      setTimeout(() => {
          if (headerRef.current) {
              const y = headerRef.current.getBoundingClientRect().top + window.scrollY;
              window.scrollTo({ top: y, behavior: 'smooth' });
          }
      }, 100);
  };

  const handleFocus = (e) => {
      setTimeout(() => {
          const targetTop = e.target.getBoundingClientRect().top;
          const offset = targetTop - (window.innerHeight * 0.3); 
          
          const scrollWrapper = e.target.closest('.overflow-y-auto');
          if (scrollWrapper) {
              scrollWrapper.scrollBy({ top: offset, behavior: 'smooth' });
          } else {
              window.scrollBy({ top: offset, behavior: 'smooth' });
          }
      }, 300);
  };

  const handleSave = async () => {
      if (!isLoggedIn || !user) {
          alert("내 정보를 안전하게 저장하려면 먼저 로그인을 해주세요.");
          setShowLogin(true);
          return;
      }

      const fullName = String(formData.full_name || '').trim();
      const username = String(formData.username || '').trim().toLowerCase();

      if (!fullName) {
          alert('이름은 필수 입력 항목입니다.');
          return;
      }

      if (!/^[a-z0-9_]{3,20}$/.test(username)) {
          alert('아이디는 영문 소문자, 숫자, 밑줄(_) 조합으로 3~20자 입력해주세요.');
          return;
      }

      const profileUpdate = {
          ...formData,
          full_name: fullName,
          username
      };

      setIsSaving(true);
      try {
          let profileUpdateQuery = supabase
              .from('profiles')
              .update(profileUpdate)
              .eq('id', user.id);

          // 내 정보 화면을 연 뒤 다른 기기에서 운전자 정보가 바뀌었다면
          // 오래된 입력값으로 최신 프로필을 덮어쓰지 않도록 서버 버전을 비교합니다.
          const expectedIdentityUpdatedAt = profile?.daily_inspection_identity_updated_at ?? null;
          profileUpdateQuery = expectedIdentityUpdatedAt === null
              ? profileUpdateQuery.is('daily_inspection_identity_updated_at', null)
              : profileUpdateQuery.eq('daily_inspection_identity_updated_at', expectedIdentityUpdatedAt);

          const { data: updatedProfile, error } = await profileUpdateQuery
              .select('*')
              .maybeSingle();

          if (error) throw error;
          if (!updatedProfile) {
              await refreshProfile().catch((refreshError) => {
                  console.warn('[Account] 충돌 후 최신 프로필을 다시 읽지 못했습니다.', refreshError);
              });
              throw new Error('다른 기기에서 내 정보가 먼저 변경되어 저장하지 않았습니다. 최신 정보를 불러왔으니 내용을 확인한 뒤 다시 저장해주세요.');
          }

          // 저장 직후 전역 AuthContext 프로필도 갱신해 화면을 다시 열어도 최신 값이 보이게 합니다.
          await refreshProfile();

          showToast('내 정보가 저장되었습니다.'); triggerHaptic('light');
          setIsEditing(false);
      } catch (error) {
          if (error?.code === '23505' ||
              /profiles_username_normalized_unique/i.test(String(error?.message || ''))) {
              alert('이미 사용 중인 아이디입니다. 다른 아이디를 입력해주세요.');
          } else {
              alert('저장에 실패했습니다: ' + error.message);
          }
      } finally {
          setIsSaving(false);
      }
  };

  const completeLogout = async (syncFirst) => {
      // 장부 로딩이 끝나기 전에는 미전송 건수를 알 수 없으므로 로그아웃을 막습니다.
      if (!isDataLoaded) {
          setLogoutError('');
          setShowLogoutOptions(true);
          return;
      }
      setIsLoggingOut(true);
      setLogoutError('');
      try {
          if (syncFirst && pendingSyncCount > 0) {
              const result = await syncPendingData();
              if (!result?.success) {
                  setLogoutError(result?.message || '동기화에 실패했습니다. 데이터는 계정에 보관됩니다.');
                  setIsLoggingOut(false);
                  return;
              }
          }
          // 새로고침 전에 IndexedDB 동기화 상태 기록이 완전히 커밋되도록 보장합니다.
          await flushPendingIndexedDbWrites();
          // Defer mode deliberately keeps this account's local pending queue.
          await signOut();
          window.location.reload();
      } catch (error) {
          setLogoutError(error.message || '로그아웃에 실패했습니다.');
          setIsLoggingOut(false);
      }
  };

  const handleAccountDeletion = async () => {
    if (!user?.id || deleteConfirmation.trim() !== '탈퇴합니다') return;

    setIsDeletingAccount(true);
    setDeleteAccountError('');

    try {
      const { data, error } = await supabase.functions.invoke('delete-account', {
        body: { confirmation: '탈퇴합니다' },
        region: FunctionRegion.ApNortheast2
      });

      if (error) {
        let message = error.message || '회원 탈퇴 요청에 실패했습니다.';
        try {
          const response = error.context;
          const payload = response && typeof response.json === 'function'
            ? await response.json()
            : null;
          if (payload?.error) message = payload.error;
        } catch (_) {}
        throw new Error(message);
      }

      if (!data?.success) {
        throw new Error(data?.error || '회원 탈퇴를 완료하지 못했습니다.');
      }

      // Restore this account's imported guest originals and release its migration archive.
      // Other accounts' guest-import backups and snapshots remain untouched.
      try {
        cleanupAccountLegacyData(user.id);
      } catch (cleanupError) {
        // The remote account deletion has succeeded. A failed local archive
        // cleanup must not make the account appear to still exist.
        console.error('[Account] 계정별 백업 정리 실패:', cleanupError);
      }
      removeDeliveryEntriesForOwner(user.id);
      localStorage.removeItem(`appSettings:v2:user:${user.id}`);
      clearDailyInspectionLocalRecords(user.id);
      await flushPendingIndexedDbWrites();
      await clearDailyInspectionReminder(user.id);
      const campReturnPrefix = getCampReturnNumberingStoragePrefix(user.id);
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith(campReturnPrefix)) {
          localStorage.removeItem(key);
        }
      });

      await supabase.auth.signOut({ scope: 'local' });
      onBack?.();
      window.location.reload();
    } catch (error) {
      setDeleteAccountError(error.message || '회원 탈퇴를 완료하지 못했습니다.');
    } finally {
      setIsDeletingAccount(false);
    }
  };

  const handleLogoutClick = async () => {
      // 로컬 큐를 읽기 전에 로그아웃하면 미전송 건수 확인을 건너뛸 수 있습니다.
      if (!isDataLoaded) {
          setLogoutError('');
          setShowLogoutOptions(true);
          return;
      }
      if (pendingSyncCount > 0) {
          setShowLogoutOptions(true);
          return;
      }
      if (window.confirm("로그아웃 하시겠습니까?\n이 계정의 데이터는 기기에 보관되며 게스트 데이터와 분리됩니다.")) {
          await completeLogout(false);
      }
  };

  const handleImportLegacyData = async () => {
      if (!user?.id) return;
      if (!isDataLoaded) {
          alert('현재 계정의 장부를 불러오는 중입니다. 잠시 후 다시 시도해주세요.');
          return;
      }
      const accountLabel = user.email || user.id;
      const isDeviceArchive = deviceArchiveEntries.length > 0 || hasDeviceArchiveSettings;
      const entryCount = isDeviceArchive ? deviceArchiveEntries.length : unclassifiedCount;
      const hasSettings = isDeviceArchive ? hasDeviceArchiveSettings : hasUnclassifiedSettings;
      const confirmed = window.confirm(
          `이 기기의 기존 데이터${entryCount > 0 ? ` 장부 ${entryCount}건` : ''}${hasSettings ? ' 및 앱 설정' : ''}을\n현재 로그인 계정(${accountLabel})에 귀속할까요?\n\n계정이 본인 계정인지 확인해주세요. 기존 계정 설정은 덮어쓰지 않습니다.`
      );
      if (!confirmed) return;

      let result;
      try {
          result = importUnclassifiedLegacyDataToAccount(user.id);
      } catch (error) {
          console.error('[GuestImport] 미분류 데이터 로컬 귀속 실패:', error);
          alert('기기에 저장하는 중 오류가 발생했습니다. 원본 자료는 보관 상태로 유지됩니다.');
          return;
      }
      if (!result || result.totalEntries === undefined) {
          alert('가져올 수 있는 보관 데이터가 없습니다. 목록을 새로고침해주세요.');
          return;
      }

      setUnclassifiedCount(0);
      setHasUnclassifiedSettings(false);
      setDeviceArchiveEntries([]);
      setHasDeviceArchiveSettings(false);
      window.dispatchEvent(new CustomEvent('deliverytracker:device-archive-updated'));

      let syncResult = { success: true, message: '서버에 전송할 장부가 없습니다.', successCount: 0, failedCount: 0 };
      if (result.imported > 0) {
          setIsSyncingPending(true);
          try {
              syncResult = await syncPendingData();
          } finally {
              setIsSyncingPending(false);
          }
      }

      const summary = `새로 추가: ${result.imported}건\n중복·기존 기록 제외: ${result.skipped}건${result.importedSettings ? '\n앱 설정도 복구했습니다.' : ''}\n${accountLabel} 계정에 귀속했습니다.\n${syncResult.message}`;
      setSyncNotice(syncResult.message);
      alert(summary);

      // Imported settings are read at app startup; reload only when settings changed.
      if (result.importedSettings) window.location.reload();
  };

  const handleKeepLegacyDataOnDevice = () => {
      if (!window.confirm(isLoggedIn
          ? '이 자료를 현재 계정과 연결하지 않고 별도 기기 보관함에 보관할까요?'
          : '미분류 자료를 게스트 장부로 복구할까요?')) return;
      const reviewOwnerId = isLoggedIn && user?.id ? user.id : 'device';
      const saved = keepUnclassifiedLegacyDataOnDevice(reviewOwnerId);
      if (!saved) {
          alert('보관 상태를 변경하지 못했습니다. 다시 시도해주세요.');
          return;
      }
      setUnclassifiedCount(0);
      setHasUnclassifiedSettings(false);
      refreshDeviceArchive();
      window.dispatchEvent(new CustomEvent('deliverytracker:device-archive-updated'));
      if (!isLoggedIn) {
          window.dispatchEvent(new CustomEvent('deliverytracker:guest-ledger-updated'));
          window.location.reload();
      }
  };

  const handleRestoreDeviceArchiveToGuest = () => {
      const confirmed = window.confirm('기기 보관함의 자료를 계정에 연결하지 않고 게스트 장부로 복구할까요?');
      if (!confirmed) return;
      const restored = keepUnclassifiedLegacyDataOnDevice('device');
      if (!restored) {
          alert('기기 보관함 자료를 복구하지 못했습니다.');
          return;
      }
      setDeviceArchiveEntries([]);
      setHasDeviceArchiveSettings(false);
      setGuestEntryCount(getAvailableGuestEntries(user?.id).length);
      window.dispatchEvent(new CustomEvent('deliverytracker:guest-ledger-updated'));
      window.dispatchEvent(new CustomEvent('deliverytracker:device-archive-updated'));
      alert('기기 보관함의 자료를 게스트 장부로 복구했습니다.');
      if (!isLoggedIn) window.location.reload();
  };

  const handleSyncPending = async () => {
      if (!isLoggedIn || pendingSyncCount <= 0 || isSyncingPending) return;
      setIsSyncingPending(true);
      setSyncNotice('');
      try {
          const result = await syncPendingData();
          setSyncNotice(result.message || '');
          if (!result.success) {
              alert(result.message || '서버 백업에 실패했습니다. 미전송 기록은 기기에 보관됩니다.');
          }
      } finally {
          setIsSyncingPending(false);
      }
  };

  if (showGuestLedgerImport && isLoggedIn && user?.id) {
    return (
      <GuestLedgerImportView
        userId={user.id}
        userEmail={user.email}
        isDarkMode={isDarkMode}
        onBack={() => {
          setGuestEntryCount(getAvailableGuestEntries(user.id).length);
          setShowGuestLedgerImport(false);
        }}
      />
    );
  }

  if (showLogin) {
    return <LoginPage onBack={() => setShowLogin(false)} isDarkMode={isDarkMode} />;
  }

  const cardClass = `flex flex-col p-3 rounded-xl shadow-sm mb-2 ${isDarkMode ? 'bg-gray-800' : 'bg-white'}`;
  const inputClass = `w-full p-3 mt-1 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${isDarkMode ? 'bg-gray-700 border-gray-600 text-white' : 'bg-white border-gray-300'}`;

  const birthParts = (formData.birth_date || '').split('-');
  const bYear = birthParts[0] || '';
  const bMonth = birthParts[1] || '';
  const bDay = birthParts[2] || '';

  const phoneParts = (formData.phone_number || '').split('-');
  const p1 = phoneParts[0] || '';
  const p2 = phoneParts[1] || '';
  const p3 = phoneParts[2] || '';

  // ✨ 현재 로그인한 계정 종류 확인
  const currentProvider = user?.app_metadata?.provider || '';


  return (
    <div className={`w-full max-w-4xl mx-auto px-2 sm:px-4 ${isEditing ? 'pb-80' : 'pb-10'}`}>
      <div className="flex items-center mb-5 pt-2">
        <button onClick={onBack} className={`p-2 rounded-full ${isDarkMode ? 'hover:bg-gray-700' : 'hover:bg-gray-200'}`}>
          <ChevronLeft size={24} />
        </button>
        <h2 className="text-2xl font-bold ml-1">계정 관리</h2>
      </div>

      {/* 가입 전 필수 정보 수정으로 들어온 경우에는 입력란을 먼저 보여줍니다. */}
      {!(autoEdit && isEditing) && (
      <>
      {/* 🟢 1. 상단 계정 정보 및 연동 영역 (통합됨) */}
      <div className={`${cardClass}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <div className={`flex-shrink-0 p-2.5 rounded-full ${isDarkMode ? 'bg-gray-700' : (isLoggedIn ? 'bg-blue-50' : 'bg-gray-100')}`}>
              {isLoggedIn ? <Cloud size={26} className="text-blue-500" /> : <UserX size={26} className="text-gray-400" />}
            </div>
            
            <div className="flex flex-col justify-center flex-1 min-w-0 py-0.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className={`text-lg font-bold leading-none truncate ${isDarkMode ? 'text-white' : 'text-gray-900'}`}>
                  {isLoggedIn ? (maskName(formData.full_name) || '사용자') : '로컬 사용자'} 님
                </h3>
                
                {isLoggedIn ? (
                    <button onClick={handleLogoutClick} className={`flex-shrink-0 px-2 py-1 rounded-md flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400 ${isDarkMode ? 'bg-red-950/40 hover:bg-red-900/50' : 'bg-red-50 hover:bg-red-100'}`}>
                        <LogOut size={14} />
                        <span>로그아웃</span>
                    </button>
                ) : (
                    <button onClick={() => setShowLogin(true)} className={`flex-shrink-0 px-3 py-1.5 rounded-md flex items-center gap-1 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors`}>
                        로그인
                    </button>
                )}
              </div>

              <p className={`mt-1.5 text-sm truncate leading-none ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>
                {isLoggedIn ? user?.email : '기기 내부에만 임시 저장 중'}
              </p>

            </div>
          </div>
        </div>

       {/* 로그인 제공자 상태를 클라우드 동기화 안내 위에 간결하게 표시 */}
        <div className="mt-3 flex items-center justify-between gap-2 px-1">
            <span className={`text-xs font-bold ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>
                계정 연동 상태
            </span>
            {isLoggedIn ? (
                <span className="text-[11px] font-bold text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/30 px-2.5 py-1 rounded-md whitespace-nowrap">
                    ✓ {currentProvider === 'google' ? 'Google' : currentProvider === 'apple' ? 'Apple' : currentProvider === 'kakao' ? '카카오' : '계정'} 연결됨
                </span>
            ) : (
                <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-md whitespace-nowrap ${isDarkMode ? 'bg-gray-700 text-gray-300' : 'bg-gray-100 text-gray-500'}`}>
                    미로그인
                </span>
            )}
        </div>

        {/* 클라우드 동기화 안내 */}
        <div className={`mt-2 py-3 w-full flex justify-center items-center rounded-lg ${
            isLoggedIn
            ? (isDarkMode ? 'bg-blue-900/30 text-blue-300' : 'bg-blue-50 text-blue-700')
            : (isDarkMode ? 'bg-gray-700 text-gray-300' : 'bg-gray-100 text-gray-600')
        }`}>
            <span className="text-xs sm:text-[13px] md:text-sm font-medium whitespace-nowrap tracking-tight px-1 sm:px-2">
                {isLoggedIn
                    ? '현재 데이터가 클라우드에 실시간 동기화되고 있습니다.'
                    : '로그인하시면 다른 기기와 데이터를 안전하게 동기화할 수 있습니다.'}
            </span>
        </div>
      </div>

      {isLoggedIn && guestEntryCount > 0 && !isGuestLedgerCardHidden && (
        <div className={`${cardClass} border ${isDarkMode ? 'border-blue-800' : 'border-blue-200'}`}>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-expanded={isGuestLedgerDetailsExpanded}
              onClick={() => setIsGuestLedgerDetailsExpanded((value) => !value)}
              className="min-w-0 flex-1 flex items-center gap-2 text-left"
            >
              <FileText size={18} className="text-blue-500 shrink-0" />
              <h3 className="font-bold truncate">게스트 장부 가져오기</h3>
              <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap ${isDarkMode ? 'bg-blue-900/50 text-blue-300' : 'bg-blue-50 text-blue-700'}`}>
                {guestEntryCount.toLocaleString()}건
              </span>
              {isGuestLedgerDetailsExpanded
                ? <ChevronUp size={18} className="shrink-0 text-gray-400" />
                : <ChevronDown size={18} className="shrink-0 text-gray-400" />}
            </button>
            <button
              type="button"
              aria-label="게스트 장부 숨기기"
              title="게스트 장부 숨기기"
              onClick={() => {
                const hidden = setGuestLedgerImportCardHidden(user.id, true);
                if (hidden) {
                  setIsGuestLedgerCardHidden(true);
                  setIsGuestLedgerDetailsExpanded(false);
                  showToast('게스트 장부를 숨겼습니다. 데이터 관리에서 다시 표시할 수 있습니다.');
                } else {
                  showToast('게스트 장부 숨김 설정을 저장하지 못했습니다.');
                }
              }}
              className={`shrink-0 rounded-lg p-2 ${isDarkMode ? 'text-gray-300 hover:bg-gray-700' : 'text-gray-500 hover:bg-gray-100'}`}
            >
              <EyeOff size={18} />
            </button>
          </div>
          {isGuestLedgerDetailsExpanded && (
            <div className="mt-3">
              <p className="text-sm text-gray-500 mb-3">
                로그인하지 않은 상태에서 저장한 장부를 날짜별로 확인하고, 개별·월별·연도별 또는 전체 단위로 현재 계정에 가져올 수 있습니다.
              </p>
              <button
                type="button"
                onClick={() => setShowGuestLedgerImport(true)}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-blue-600 text-white font-semibold py-2.5 text-sm"
              >
                게스트 장부 선택하기
                <ArrowRight size={16} />
              </button>
            </div>
          )}
        </div>
      )}

      {(unclassifiedCount > 0 || hasUnclassifiedSettings) && (
        <div className={`${cardClass} border ${isDarkMode ? 'border-amber-700' : 'border-amber-200'}`}>
          <div className="flex items-center gap-2 mb-2">
            <AlertCircle size={18} className="text-amber-500" />
            <h3 className="font-bold">기존 장부 확인</h3>
          </div>
          <p className="text-sm text-gray-500 mb-3">
            이 기기에 계정 소유권이 확인되지 않은 기존 데이터가 있습니다. {unclassifiedCount > 0 ? `장부 ${unclassifiedCount}건` : ''}{hasUnclassifiedSettings ? ' 앱 설정 포함' : ''}. {isLoggedIn ? `현재 로그인 계정(${user?.email || user?.id})이 본인 계정인지 확인한 뒤 귀속할 수 있습니다. 기존 계정 설정은 덮어쓰지 않으며, 귀속 후 서버 백업을 시도합니다.` : '로그인한 뒤 귀속할 계정을 확인할 수 있습니다.'}
          </p>
          <div className="flex flex-col gap-2">
            {isLoggedIn && (
              <button onClick={handleImportLegacyData} className="w-full rounded-lg bg-blue-600 text-white font-semibold py-2.5 text-sm">
                확인한 계정에 데이터 귀속
              </button>
            )}
            {!isLoggedIn && (
              <button onClick={handleKeepLegacyDataOnDevice} className={`w-full rounded-lg py-2.5 text-sm font-semibold ${isDarkMode ? 'bg-gray-700 text-gray-200' : 'bg-gray-100 text-gray-700'}`}>
                게스트 장부로 보관
              </button>
            )}
            <button onClick={() => { setUnclassifiedCount(0); setHasUnclassifiedSettings(false); }} className="w-full py-2 text-sm text-gray-500">
              나중에 결정
            </button>
          </div>
        </div>
      )}

      {(deviceArchiveEntries.length > 0 || hasDeviceArchiveSettings) && (
        <div className={`${cardClass} border ${isDarkMode ? 'border-slate-600' : 'border-slate-300'}`}>
          <div className="flex items-center gap-2 mb-2">
            <FileText size={18} className="text-slate-500" />
            <h3 className="font-bold">기기 보관함</h3>
            <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-200">
              {deviceArchiveEntries.length.toLocaleString()}건
            </span>
          </div>
          <p className="text-sm text-gray-500 mb-3">
            계정에 연결하지 않고 이 기기에만 보관한 자료입니다. 현재 로그인 계정과 자동으로 연결되지 않습니다.
            {hasDeviceArchiveSettings ? ' 이전 앱 설정도 포함되어 있습니다.' : ''}
          </p>
          <button
            type="button"
            onClick={() => setShowDeviceArchive((value) => !value)}
            aria-expanded={showDeviceArchive}
            className={`w-full rounded-lg border px-3 py-2 text-sm font-semibold ${isDarkMode ? 'border-slate-600 text-slate-200' : 'border-slate-300 text-slate-700'}`}
          >
            {showDeviceArchive ? '보관 자료 접기' : '보관 자료 확인'}
          </button>
          {showDeviceArchive && (
            <div className={`mt-3 max-h-56 space-y-2 overflow-y-auto rounded-lg p-2 ${isDarkMode ? 'bg-slate-900' : 'bg-slate-50'}`}>
              {deviceArchiveEntries.length === 0 && (
                <p className="py-2 text-center text-xs text-gray-500">보관된 장부가 없습니다. 앱 설정만 보관되어 있습니다.</p>
              )}
              {deviceArchiveEntries.map((entry, index) => {
                const dateLabel = String(entry?.date || '').slice(0, 10) || '날짜 없음';
                const kindLabel = entry?.type === 'expense' ? '지출' : '수익';
                const itemNames = Array.isArray(entry?.customItems)
                  ? entry.customItems.map((item) => item?.name || item?.key).filter(Boolean).slice(0, 3).join(' · ')
                  : '';
                const summary = entry?.memo || itemNames || '상세 항목 없음';
                return (
                  <div key={entry?.id || index} className={`flex min-w-0 items-start justify-between gap-2 border-b pb-2 last:border-b-0 ${isDarkMode ? 'border-slate-700' : 'border-slate-200'}`}>
                    <div className="min-w-0">
                      <p className="text-xs font-bold">{dateLabel} · {kindLabel}</p>
                      <p className="truncate text-[11px] text-gray-500">{summary}</p>
                    </div>
                    <span className="shrink-0 text-[10px] text-gray-400">{entry?.round ? entry.round + '회전' : ''}</span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="mt-3 flex flex-col gap-2">
            {isLoggedIn && (
              <button
                type="button"
                onClick={handleImportLegacyData}
                className="w-full rounded-lg bg-blue-600 py-2.5 text-sm font-semibold text-white"
              >
                {user?.email ? user.email + ' 계정에 귀속' : '현재 계정에 귀속'}
              </button>
            )}
            <button
              type="button"
              onClick={handleRestoreDeviceArchiveToGuest}
              className={`w-full rounded-lg py-2.5 text-sm font-semibold ${isDarkMode ? 'bg-gray-700 text-gray-200' : 'bg-gray-100 text-gray-700'}`}
            >
              게스트 장부로 복구
            </button>
          </div>
        </div>
      )}

      {isLoggedIn && pendingSyncCount > 0 && (
        <div className={`${cardClass} border ${isDarkMode ? 'border-orange-800' : 'border-orange-200'}`}>
          <div className="flex items-center gap-2 mb-2">
            <Cloud size={18} className="text-orange-500" />
            <h3 className="font-bold">서버 백업 대기</h3>
            <span className="ml-auto rounded-full bg-orange-50 px-2 py-0.5 text-xs font-bold text-orange-700 dark:bg-orange-900/40 dark:text-orange-300">
              {pendingSyncCount.toLocaleString()}건
            </span>
          </div>
          <p className="mb-3 text-sm text-gray-500">
            기기에는 저장되어 있지만 서버 백업이 완료되지 않은 장부입니다. 네트워크 연결 후 다시 동기화할 수 있습니다.
          </p>
          {syncNotice && <p className="mb-2 text-xs text-gray-500">{syncNotice}</p>}
          <button
            type="button"
            disabled={isSyncingPending || !isDataLoaded}
            onClick={handleSyncPending}
            className="w-full rounded-lg bg-blue-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {isSyncingPending ? '서버 백업 중...' : '미전송 장부 다시 동기화'}
          </button>
        </div>
      )}

      </>
      )}

      {/* 🟢 2. 내 정보 수정 영역 (통합됨) */}
      <div className={`${cardClass}`}>
        <div ref={headerRef} className={`flex justify-between items-center border-b pb-3 mb-1 sticky top-0 z-10 -mx-3 px-3 pt-3 -mt-3 rounded-t-xl ${isDarkMode ? 'border-gray-700 bg-gray-800' : 'border-gray-200 bg-white'}`}>
            <div className="flex items-center gap-2">
                <h3 className="font-bold text-lg">내 정보 🔒</h3>
                {!isEditing && (
                    <button onClick={() => setShowUnmasked(!showUnmasked)} className="p-1 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700">
                        {showUnmasked ? <EyeOff size={18} className="text-gray-500" /> : <Eye size={18} className="text-gray-500" />}
                    </button>
                )}
            </div>
            {!isEditing ? (
                <button onClick={handleEditClick} className="text-blue-500 font-bold text-sm bg-blue-50 dark:bg-blue-900/30 px-3 py-1.5 rounded-lg active:scale-95">
                    수정하기
                </button>
            ) : (
                <button onClick={handleSave} disabled={isSaving} className="text-white font-bold text-sm bg-blue-600 px-4 py-1.5 rounded-lg active:scale-95 disabled:opacity-50">
                    {isSaving ? '저장 중...' : '저장 완료'}
                </button>
            )}
        </div>

        <p className="text-xs text-gray-500 mb-4 px-1">
            * 입력하신 개인정보는 인사 관리와 배송 업무를 위해 소속 팀의 관리자에게만 제한적으로 제공됩니다.
        </p>

        {!isEditing && (
            <div className="space-y-4 text-sm px-1">
                <div className="flex"><span className="w-24 text-gray-500">이름</span>
                    <span className="font-medium">{showUnmasked ? (formData.full_name || '-') : maskName(formData.full_name)}</span></div>
                <div className="flex"><span className="w-24 text-gray-500">아이디</span>
                    <span className="font-medium break-all">{formData.username || '-'}</span></div>
                <div className="flex"><span className="w-24 text-gray-500">연락처</span> 
                    <span className="font-medium">{showUnmasked ? (formData.phone_number || '-') : maskPhone(formData.phone_number)}</span></div>
               <div className="flex"><span className="w-24 text-gray-500">생년월일</span> 
                    <span className="font-medium">{formData.birth_date || '-'}</span></div>
                <div className="flex"><span className="w-24 text-gray-500">지역</span> 
                    <span className="font-medium">{formData.region || '-'}</span></div>
                <div className="flex"><span className="w-24 text-gray-500">운송사업자명</span>
                    <span className="font-medium">{formData.transport_company_name || '-'}</span></div>
                <div className="flex"><span className="w-24 text-gray-500">차량번호</span> 
                    <span className="font-medium">{showUnmasked ? (formData.vehicle_number || '-') : maskVehicle(formData.vehicle_number)}</span></div>
            </div>
        )}

        {isEditing && (
            <div className="space-y-4 px-1 pb-2">
                <div>
                    <label className="text-sm text-gray-500">이름 <span className="text-red-500">*</span></label>
                    <input
                        type="text"
                        name="full_name"
                        value={formData.full_name}
                        onChange={handleChange}
                        onFocus={handleFocus}
                        required
                        maxLength={60}
                        className={inputClass}
                        placeholder="예: 홍길동"
                    />
                </div>
                <div>
                    <label className="text-sm text-gray-500">아이디 <span className="text-red-500">*</span></label>
                    <input
                        type="text"
                        name="username"
                        value={formData.username}
                        onChange={handleChange}
                        onFocus={handleFocus}
                        required
                        minLength={3}
                        maxLength={20}
                        pattern="[a-z0-9_]{3,20}"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        className={inputClass}
                        placeholder="예: hong123"
                    />
                    <p className="mt-1 text-xs leading-5 text-gray-500">
                        근무 및 휴무 교환 때 사용됩니다.
                    </p>
                </div>
                <div>
                    <label className="text-sm text-gray-500">운송사업자명</label>
                    <input
                        type="text"
                        name="transport_company_name"
                        value={formData.transport_company_name}
                        onChange={handleChange}
                        onFocus={handleFocus}
                        maxLength={100}
                        className={inputClass}
                        placeholder="예: OO운수"
                    />
                </div>
                <div>
                    <label className="text-sm text-gray-500">차량번호</label>
                    <input
                        type="text"
                        name="vehicle_number"
                        value={formData.vehicle_number}
                        onChange={handleChange}
                        onFocus={handleFocus}
                        maxLength={30}
                        className={inputClass}
                        placeholder="예: 서울82배8282"
                    />
                </div>
                <div>
                    <label className="text-sm text-gray-500">연락처</label>
                    <div className={`flex items-center justify-between w-full mt-1 border rounded-lg focus-within:ring-2 focus-within:ring-blue-500 overflow-hidden ${isDarkMode ? 'bg-gray-700 border-gray-600' : 'bg-white border-gray-300'}`}>
                        <input 
                            id="p1" type="tel" value={p1} onChange={(e) => handlePhoneChange(e, 'p1')} onFocus={handleFocus}
                            placeholder="010" maxLength={3} className="flex-1 py-3 bg-transparent text-center focus:outline-none min-w-0"
                        />
                        <span className="text-gray-400 font-bold flex-shrink-0 px-1">-</span>
                        <input 
                            id="p2" type="tel" value={p2} onChange={(e) => handlePhoneChange(e, 'p2')} onFocus={handleFocus}
                            placeholder="1234" maxLength={4} className="flex-1 py-3 bg-transparent text-center focus:outline-none min-w-0"
                        />
                        <span className="text-gray-400 font-bold flex-shrink-0 px-1">-</span>
                        <input 
                            id="p3" type="tel" value={p3} onChange={(e) => handlePhoneChange(e, 'p3')} onFocus={handleFocus}
                            placeholder="5678" maxLength={4} className="flex-1 py-3 bg-transparent text-center focus:outline-none min-w-0"
                        />
                    </div>
                </div>
                <div className="flex flex-col gap-4">
                    <div className="flex-1">
                        <label className="text-sm text-gray-500">생년월일</label>
                        <div className={`flex items-center justify-between w-full mt-1 border rounded-lg focus-within:ring-2 focus-within:ring-blue-500 overflow-hidden ${isDarkMode ? 'bg-gray-700 border-gray-600' : 'bg-white border-gray-300'}`}>
                            <input 
                                id="bYear" type="tel" value={bYear} onChange={(e) => handleDateChange(e, 'year')} onFocus={handleFocus}
                                placeholder="YYYY" maxLength={4} className="flex-1 py-3 bg-transparent text-center focus:outline-none min-w-0"
                            />
                            <span className="text-gray-400 font-bold flex-shrink-0 px-1">-</span>
                            <input 
                                id="bMonth" type="tel" value={bMonth} onChange={(e) => handleDateChange(e, 'month')} onFocus={handleFocus}
                                placeholder="MM" maxLength={2} className="flex-1 py-3 bg-transparent text-center focus:outline-none min-w-0"
                            />
                            <span className="text-gray-400 font-bold flex-shrink-0 px-1">-</span>
                            <input 
                                id="bDay" type="tel" value={bDay} onChange={(e) => handleDateChange(e, 'day')} onFocus={handleFocus}
                                placeholder="DD" maxLength={2} className="flex-1 py-3 bg-transparent text-center focus:outline-none min-w-0"
                            />
                        </div>
                    </div>
                    <div className="w-full">
                        <label className="text-sm text-gray-500">성별</label>
                        <select name="gender" value={formData.gender} onChange={handleChange} onFocus={handleFocus} className={inputClass}>
                            <option value="남성">남성</option>
                            <option value="여성">여성</option>
                        </select>
                    </div>
                </div>
                <div>
                    <label className="text-sm text-gray-500">활동 지역 및 캠프</label>
                    <button
                        type="button"
                        onClick={() => setIsRegionModalOpen(true)}
                        className={`w-full p-3 mt-1 border rounded-lg text-left flex items-center justify-between focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                            isDarkMode ? 'bg-gray-700 border-gray-600 text-white' : 'bg-white border-gray-300 text-gray-900'
                        }`}
                    >
                        <span className={formData.region ? '' : 'text-gray-400'}>
                            {formData.region || '지역 및 캠프를 선택해주세요'}
                        </span>
                        <span className="text-xs bg-blue-500 text-white px-2.5 py-1 rounded-md font-medium">
                            변경
                        </span>
                    </button>
                </div>
            </div>
        )}
      </div>


      {isLoggedIn && (
        <div className={`mt-8 pt-5 border-t ${isDarkMode ? 'border-gray-700' : 'border-gray-200'}`}>
          <p className={`mb-2 text-[11px] font-medium ${isDarkMode ? 'text-gray-500' : 'text-gray-400'}`}>
            계정 관련 요청
          </p>
          <div className="flex flex-col items-start gap-2">
            <button
              type="button"
              onClick={() => { setDeleteConfirmation(''); setDeleteAccountError(''); setShowDeleteAccount(true); }}
              className={`text-xs underline underline-offset-2 ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}
            >
              회원 탈퇴
            </button>
          </div>
        </div>
      )}

      {showDeleteAccount && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4">
          <div className={`w-full max-w-md rounded-2xl p-5 shadow-2xl ${isDarkMode ? 'bg-gray-800 text-white' : 'bg-white text-gray-900'}`}>
            <h3 className="text-lg font-bold text-red-600 dark:text-red-400">회원 탈퇴</h3>
            <p className="mt-3 text-sm leading-6">
              탈퇴하면 로그인 계정과 개인 장부, 설정, 반품 채번 정보 및 개인 요청 기록이 삭제됩니다.
              회사의 확정 근무표와 다른 직원의 기록은 보존됩니다.
            </p>
            <ul className="mt-3 list-disc pl-5 text-xs leading-5 text-gray-500 space-y-1">
              <li>회사 대표라면 먼저 대표 권한을 다른 관리자에게 이전해야 합니다.</li>
              <li>회사 소속 직원이라면 먼저 팀 관리에서 팀 나가기를 완료해야 합니다.</li>
              <li>이 기기의 해당 계정 장부와 설정도 삭제됩니다. 게스트 및 다른 계정 자료는 유지됩니다.</li>
              <li>탈퇴 후에는 계정을 복구할 수 없습니다.</li>
            </ul>
            <label className="block mt-4 text-sm font-semibold" htmlFor="delete-account-confirmation">
              확인을 위해 '탈퇴합니다'를 입력하세요.
            </label>
            <input
              id="delete-account-confirmation"
              value={deleteConfirmation}
              onChange={(event) => setDeleteConfirmation(event.target.value)}
              placeholder="탈퇴합니다"
              autoComplete="off"
              className={`mt-2 w-full rounded-lg border px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-red-500 ${isDarkMode ? 'bg-gray-700 border-gray-600 text-white' : 'bg-white border-gray-300 text-gray-900'}`}
            />
            {deleteAccountError && <p className="mt-3 text-sm text-red-500">{deleteAccountError}</p>}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                disabled={isDeletingAccount}
                onClick={() => setShowDeleteAccount(false)}
                className={`flex-1 rounded-lg py-3 text-sm font-semibold ${isDarkMode ? 'bg-gray-700' : 'bg-gray-100'} disabled:opacity-50`}
              >
                취소
              </button>
              <button
                type="button"
                disabled={isDeletingAccount || deleteConfirmation.trim() !== '탈퇴합니다'}
                onClick={() => {
                  setShowDeleteAccount(false);
                  setShowFinalDeleteConfirmation(true);
                }}
                className="flex-1 rounded-lg bg-red-600 py-3 text-sm font-semibold text-white disabled:opacity-40"
              >
                계정 영구 삭제
              </button>
            </div>
          </div>
        </div>
      )}

      {showFinalDeleteConfirmation && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/70 p-4">
          <div className={`w-full max-w-sm rounded-2xl p-5 shadow-2xl ${isDarkMode ? 'bg-gray-800 text-white' : 'bg-white text-gray-900'}`}>
            <h3 className="text-lg font-bold text-red-600 dark:text-red-400">
              정말 계정을 영구 삭제하시겠습니까?
            </h3>
            <p className="mt-3 text-sm leading-6">
              삭제 후에는 계정과 개인 데이터를 복구할 수 없습니다.
            </p>
            {deleteAccountError && (
              <p className="mt-3 text-sm text-red-500">{deleteAccountError}</p>
            )}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                disabled={isDeletingAccount}
                onClick={() => {
                  setShowFinalDeleteConfirmation(false);
                  setDeleteAccountError('');
                  setShowDeleteAccount(true);
                }}
                className={`flex-1 rounded-lg py-3 text-sm font-semibold ${isDarkMode ? 'bg-gray-700' : 'bg-gray-100'} disabled:opacity-50`}
              >
                취소
              </button>
              <button
                type="button"
                disabled={isDeletingAccount}
                onClick={handleAccountDeletion}
                className="flex-1 rounded-lg bg-red-600 py-3 text-sm font-semibold text-white disabled:opacity-40"
              >
                {isDeletingAccount ? '삭제 중...' : '최종 삭제'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showLogoutOptions && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
          <div className={`w-full max-w-sm rounded-2xl p-4 shadow-xl ${isDarkMode ? 'bg-gray-800 text-white' : 'bg-white text-gray-900'}`}>
            <h3 className="font-bold text-lg mb-2">
              {!isDataLoaded ? '계정 장부 확인 중' : pendingSyncCount > 0 ? `미전송 장부 ${pendingSyncCount}건` : '장부 확인 완료'}
            </h3>
            <p className="text-sm text-gray-500 mb-4">
              {!isDataLoaded
                ? '현재 계정의 장부를 불러오고 있습니다. 장부 확인이 끝날 때까지 로그아웃할 수 없습니다.'
                : pendingSyncCount > 0
                  ? '로그아웃해도 미전송 장부는 이 계정의 기기 저장소에 보관됩니다. 다른 계정에서는 보이지 않습니다.'
                  : '미전송 장부가 없습니다. 로그아웃할 수 있습니다.'}
            </p>
            {logoutError && <p className="text-sm text-red-500 mb-3">{logoutError}</p>}
            <div className="flex flex-col gap-2">
              {isDataLoaded && pendingSyncCount > 0 ? (
                <>
                  <button disabled={isLoggingOut} onClick={() => completeLogout(true)} className="w-full rounded-lg bg-blue-600 text-white py-3 font-semibold disabled:opacity-50">
                    {isLoggingOut ? '처리 중...' : '동기화 후 로그아웃'}
                  </button>
                  <button disabled={isLoggingOut} onClick={() => completeLogout(false)} className={`w-full rounded-lg py-3 font-semibold disabled:opacity-50 ${isDarkMode ? 'bg-gray-700' : 'bg-gray-100'}`}>
                    나중에 동기화하고 로그아웃
                  </button>
                </>
              ) : isDataLoaded ? (
                <button disabled={isLoggingOut} onClick={() => completeLogout(false)} className="w-full rounded-lg bg-blue-600 text-white py-3 font-semibold disabled:opacity-50">
                  로그아웃
                </button>
              ) : null}
              <button disabled={isLoggingOut} onClick={() => { setShowLogoutOptions(false); setLogoutError(''); }} className="w-full py-2 text-sm text-gray-500">
                {isDataLoaded ? '취소' : '확인'}
              </button>
            </div>
          </div>
        </div>
      )}

      <RegionCampModal 
          isOpen={isRegionModalOpen}
          onClose={() => setIsRegionModalOpen(false)}
          isDarkMode={isDarkMode}
          currentRegion={formData.region}
          onSelect={(selectedRegion) => {
              setFormData(prev => ({ ...prev, region: selectedRegion }));
          }}
      />
    </div>
  );
}

export default AccountView;