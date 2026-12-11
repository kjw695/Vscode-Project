import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, ClipboardCheck, Printer, History, CalendarDays, ChevronLeft, ChevronRight, Bell, X } from 'lucide-react';
import { hydrateDailyInspectionStorage, listDailyInspectionRecords, readDailyInspectionRecord, saveDailyInspectionRecord, readSavedDriverSignature, saveSavedDriverSignature, readSavedTransportCompanyName, saveSavedTransportCompanyName, readSavedDriverIdentity, saveSavedDriverIdentity, savePendingDailyInspectionProfileIdentity, clearPendingDailyInspectionProfileIdentity, listAllLocalDailyInspectionRecords, markDailyInspectionRecordSynced, isDailyInspectionLegacyMigrationComplete, markDailyInspectionLegacyMigrationComplete } from '../../services/dailyInspectionService';
import { readLatestDailyInspectionSignatureFromServer, saveDailyInspectionSignatureToServer, readDailyInspectionRecordFromServer, listDailyInspectionRecordsFromServer, listRecentDailyInspectionDatesFromServer, saveDailyInspectionRecordToServer, saveDailyInspectionProfileIdentityToServer, getDeviceDateKey, getDeviceDateYearsAgo } from '../../services/dailyInspectionCloudService';
import { syncPendingDailyInspectionRecords, waitForDailyInspectionSync } from '../../services/dailyInspectionSyncService';
import { App as CapacitorApp } from '@capacitor/app';
import { printDailyInspectionMonth } from './dailyInspectionPrint';
import SignaturePad from './DailyInspectionSignaturePad';
import { useAuth } from '../../contexts/AuthContext';
import { enableDailyInspectionReminder, disableDailyInspectionReminder, readDailyInspectionReminder } from '../../services/dailyInspectionReminderService';

const INSPECTION_GROUPS = [
 { title:'외관점검', items:[
  {id:'cleanliness',label:'번호판, 전면유리, 후사경 등의 청결상태'},
  {id:'lighting',label:'후미등, 차폭등 등 등화장치 작동상태'},
  {id:'wipers',label:'창닦이기 작동상태'},
  {id:'cargoBody',label:'적재함(보조지지대 포함), 측면 보호대, 후부반사판, 트레일러 연결장치의 부착 상태 및 훼손 여부'}
 ]},
 { title:'상태점검', items:[
  {id:'tires',label:'타이어 손상 및 마모(1.6mm이상) 여부'},
  {id:'cargoFixing',label:'화물, 적재함 지지대(판스프링) 등의 고정상태'},
  {id:'wheelNuts',label:'바퀴 너트 등 균열 여부'}
 ]},
 { title:'기타', items:[
  {id:'fluidsAndWarning',label:'냉각수, 공기압, 엔진오일 등 차량 이상 여부(계기판 확인)'},
  {id:'seatBelt',label:'좌석 안전띠 상태'},
  {id:'fireExtinguisher',label:'소화기 비치 여부'},
  {id:'warningTriangle',label:'안전삼각대 등 비치 여부'}
 ]}
];
const ALL_ITEMS=INSPECTION_GROUPS.flatMap(group=>group.items);
const formatDateLabel=(dateKey)=>{
 if(!dateKey)return '';
 const [year,month,day]=dateKey.split('-').map(Number);
 const date=new Date(year,month-1,day);
 return `${year}년 ${month}월 ${day}일 (${['일','월','화','수','목','금','토'][date.getDay()]})`;
};
const getTimePickerParts=(value='07:00')=>{
 const [rawHour,rawMinute]=String(value).split(':').map(Number);
 const hour24=Number.isFinite(rawHour)?rawHour:7;
 return {
  period:hour24>=12?'오후':'오전',
  hour:(hour24%12)||12,
  minute:Number.isFinite(rawMinute)?rawMinute:0
 };
};
const formatReminderTime=(period,hour,minute)=>{
 const hour24=(Number(hour)%12)+(period==='오후'?12:0);
 return `${String(hour24).padStart(2,'0')}:${String(minute).padStart(2,'0')}`;
};
const formatReminderTimeLabel=(value)=>{
 const parts=getTimePickerParts(value);
 return `${parts.period} ${String(parts.hour).padStart(2,'0')}:${String(parts.minute).padStart(2,'0')}`;
};
const PERIOD_OPTIONS=['오전','오후'];
const HOUR_OPTIONS=Array.from({length:12},(_,index)=>index+1);
const MINUTE_OPTIONS=Array.from({length:60},(_,index)=>index);
const WHEEL_ROW_HEIGHT=88;
const repeatWheelOptions=(options)=>Array.from({length:5},()=>options).flat();
const PERIOD_WHEEL_OPTIONS=repeatWheelOptions(PERIOD_OPTIONS);
const HOUR_WHEEL_OPTIONS=repeatWheelOptions(HOUR_OPTIONS);
const MINUTE_WHEEL_OPTIONS=repeatWheelOptions(MINUTE_OPTIONS);

const formatTimestamp=(value)=>{
 if(!value)return '-';
 const d=new Date(value);
 if(Number.isNaN(d.getTime()))return '-';
 return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
};

const mergeDailyInspectionRecords=(recordGroups,monthKey)=>{
 const recordsByDate=new Map();
 recordGroups.forEach(group=>(group||[]).forEach(item=>{
  if(!item)return;
  const itemDate=String(item.inspectionDate||item.date||'').slice(0,10);
  if(!itemDate||itemDate.slice(0,7)!==monthKey)return;
  const previous=recordsByDate.get(itemDate);
  const itemTime=new Date(item.updatedAt||item.completedAt||0).getTime()||0;
  const previousTime=previous?new Date(previous.updatedAt||previous.completedAt||0).getTime()||0:0;
  if(!previous||itemTime>=previousTime)recordsByDate.set(itemDate,item);
 }));
 return [...recordsByDate.values()].sort((a,b)=>
  String(a.inspectionDate||a.date||'').localeCompare(String(b.inspectionDate||b.date||''))
 );
};

const createProfileIdentityQueueId=()=>(
 typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function'
  ?crypto.randomUUID()
  :`profile-identity-${Date.now()}-${Math.random().toString(36).slice(2)}`
);

const DailyInspectionView=({onBack,onSaved,date,userId,profile,isDarkMode,isAndroid=false,scheduleStatus='work',reminderOffDates=[]})=>{
 const [answers,setAnswers]=useState({});
 const [actionNotes,setActionNotes]=useState('');
 const [saveError,setSaveError]=useState('');
 const [saveNotice,setSaveNotice]=useState('');
 const [isSaved,setIsSaved]=useState(false);
 const [isSavingRecord,setIsSavingRecord]=useState(false);
 const [transportCompanyName,setTransportCompanyName]=useState(()=>profile?.transport_company_name??readSavedTransportCompanyName(userId));
 const [driverName,setDriverName]=useState(()=>profile?.full_name||profile?.display_name||readSavedDriverIdentity(userId).driverName||'');
 const [vehicleNumber,setVehicleNumber]=useState(()=>profile?.vehicle_number||readSavedDriverIdentity(userId).vehicleNumber||'');
 const [driverSignature,setDriverSignature]=useState('');
 const [savedDriverSignature,setSavedDriverSignature]=useState('');
 const [signatureMessage,setSignatureMessage]=useState('');
 const [correctionReason,setCorrectionReason]=useState('');
 const [currentRecord,setCurrentRecord]=useState(null);
 const [monthRecords,setMonthRecords]=useState([]);
 const [loadedMonth,setLoadedMonth]=useState('');
 const [selectedMonth,setSelectedMonth]=useState(String(date||'').slice(0,7));
 const selectedMonthRef=useRef(selectedMonth);
 selectedMonthRef.current=selectedMonth;
 const [isMonthPickerOpen,setIsMonthPickerOpen]=useState(false);
 const [monthPickerYear,setMonthPickerYear]=useState(Number(String(date||'').slice(0,4))||new Date().getFullYear());
 const [reminderTime,setReminderTime]=useState('07:00');
 const [reminderIncludeOffDays,setReminderIncludeOffDays]=useState(false);
 const [isReminderSettingsOpen,setIsReminderSettingsOpen]=useState(false);
 const [reminderPeriod,setReminderPeriod]=useState('오전');
 const [reminderHour,setReminderHour]=useState(7);
 const [reminderMinute,setReminderMinute]=useState(0);
 const [wheelScrollIndexes,setWheelScrollIndexes]=useState({period:0,hour:0,minute:0});
 const periodWheelRef=useRef(null);
 const hourWheelRef=useRef(null);
 const minuteWheelRef=useRef(null);
 const [reminderEnabled,setReminderEnabled]=useState(false);
 const [reminderMessage,setReminderMessage]=useState('');
 const [isSavingReminder,setIsSavingReminder]=useState(false);
 const [isSavingProfile,setIsSavingProfile]=useState(false);
 const [profileSaveMessage,setProfileSaveMessage]=useState('');
 const [profileSaveError,setProfileSaveError]=useState('');
 const legacySyncDoneRef=useRef(false);
 const legacySyncPromiseRef=useRef(null);
 const savingRecordRef=useRef(false);
 const refreshRecordsRef=useRef(null);
 const refreshRequestIdRef=useRef(0);
 const formTouchedRef=useRef(false);
 const profileIdentityUpdatedAtRef=useRef(profile?.daily_inspection_identity_updated_at??null);
 const markFormTouched=()=>{formTouchedRef.current=true;};
 const {user:authUser,refreshProfile}=useAuth();
 const isCurrentInspectionDate=String(date||'').slice(0,10)===getDeviceDateKey();

 const applyFreshProfileIdentity=(freshProfile)=>{
  if(!freshProfile)return;
  profileIdentityUpdatedAtRef.current=freshProfile.daily_inspection_identity_updated_at??null;
  const freshName=freshProfile.full_name||freshProfile.display_name||'';
  const freshVehicle=freshProfile.vehicle_number||'';
  const freshCompany=freshProfile.transport_company_name||'';
  setDriverName(freshName);
  setVehicleNumber(freshVehicle);
  setTransportCompanyName(freshCompany);
  try{
   saveSavedDriverIdentity(userId,{driverName:freshName,vehicleNumber:freshVehicle});
   saveSavedTransportCompanyName(userId,freshCompany);
  }catch(storageError){
   console.warn('[DailyInspection] 최신 계정 정보의 기기 캐시 갱신 실패:',storageError);
  }
 };

 useEffect(()=>{
  if(!formTouchedRef.current){
   profileIdentityUpdatedAtRef.current=profile?.daily_inspection_identity_updated_at??null;
   const cachedIdentity=readSavedDriverIdentity(userId);
   const historicalRecord=String(date||'').slice(0,10)!==getDeviceDateKey()
    ? readDailyInspectionRecord(userId,date)
    : null;
   const resolvedName=historicalRecord?.driverName||profile?.full_name||profile?.display_name||cachedIdentity.driverName||'';
   const resolvedVehicle=historicalRecord?.vehicleNumber||profile?.vehicle_number||cachedIdentity.vehicleNumber||'';
   const resolvedCompanyName=historicalRecord
    ? (historicalRecord.transportCompanyName??'')
    : (profile?.transport_company_name??readSavedTransportCompanyName(userId));
   setDriverName(resolvedName);
   setVehicleNumber(resolvedVehicle);
   setTransportCompanyName(resolvedCompanyName||'');
   if(profile?.id){
    saveSavedDriverIdentity(userId,{
     driverName:profile?.full_name||profile?.display_name||'',
     vehicleNumber:profile?.vehicle_number||''
    });
   }
   if(profile?.transport_company_name!=null){
    saveSavedTransportCompanyName(userId,profile.transport_company_name);
   }
  }
  setProfileSaveMessage('');setProfileSaveError('');
 },[userId,date,profile?.id,profile?.full_name,profile?.display_name,profile?.vehicle_number,profile?.transport_company_name,profile?.daily_inspection_identity_updated_at]);

 const syncPendingLocalRecords = () => {
  if (!authUser?.id || savingRecordRef.current) return Promise.resolve();
  return syncPendingDailyInspectionRecords(userId, authUser.id);
 };

 const refreshRecords=async()=>{
  const refreshRequestId=++refreshRequestIdRef.current;
  // IndexedDB 점검·서명 카드를 먼저 적재해 localStorage 정리 이후에도 기기 기록을 즉시 표시합니다.
  await hydrateDailyInspectionStorage(userId);
  if(refreshRequestId!==refreshRequestIdRef.current)return;
  // 기기 기록은 서버 요청 전에 즉시 표시합니다. 이미 입력을 시작했다면 화면의 값을 건드리지 않습니다.
  const localLatest=readDailyInspectionRecord(userId,date);
  const cachedCompanyName=readSavedTransportCompanyName(userId);
  let savedSignature=readSavedDriverSignature(userId);
  const localIdentity=readSavedDriverIdentity(userId);
  let currentProfile=profile;
  if(!formTouchedRef.current){
   setCurrentRecord(localLatest);
   setAnswers(localLatest?.answers&&typeof localLatest.answers==='object'?localLatest.answers:{});
   setActionNotes(localLatest?.actionNotes||'');
   setTransportCompanyName(isCurrentInspectionDate
    ? (profile?.transport_company_name??localLatest?.transportCompanyName??cachedCompanyName??'')
    : (localLatest?.transportCompanyName??profile?.transport_company_name??cachedCompanyName??''));
   setDriverName(isCurrentInspectionDate
    ? (profile?.full_name||profile?.display_name||localLatest?.driverName||localIdentity.driverName||'')
    : (localLatest?.driverName||profile?.full_name||profile?.display_name||localIdentity.driverName||''));
   setVehicleNumber(isCurrentInspectionDate
    ? (profile?.vehicle_number||localLatest?.vehicleNumber||localIdentity.vehicleNumber||'')
    : (localLatest?.vehicleNumber||profile?.vehicle_number||localIdentity.vehicleNumber||''));
   setSavedDriverSignature(savedSignature);
   setDriverSignature(localLatest?.driverSignature||savedSignature||'');
   setSignatureMessage('');
   setIsSaved(Boolean(localLatest?.completedAt||localLatest?.updatedAt));
   setCorrectionReason('');
  }
  let latest=null;
  if(authUser?.id){
   try{
    await syncPendingLocalRecords();
    // 다른 기기에서 변경한 계정 기본 정보도 화면 복귀 시 서버에서 다시 읽습니다.
    try{
     currentProfile=await refreshProfile()||currentProfile;
     if(!formTouchedRef.current){
      profileIdentityUpdatedAtRef.current=currentProfile?.daily_inspection_identity_updated_at??null;
     }
    }catch(profileError){
     console.warn('[DailyInspection] 계정 기본 정보 조회 실패. 기존 프로필 정보를 유지합니다.',profileError);
    }
    // 구기록 이관은 계정별 완료 표식을 기기에 보관해 화면을 다시 열어도 반복하지 않습니다.
    if(!legacySyncDoneRef.current&&!isDailyInspectionLegacyMigrationComplete(userId)){
     if(!legacySyncPromiseRef.current){
      legacySyncPromiseRef.current=(async()=>{
       const localRecords=listAllLocalDailyInspectionRecords(userId);
       if(localRecords.length){
        const cutoffKey=getDeviceDateYearsAgo(2);
        // 이관 중복 확인에는 날짜만 필요하므로 전체 기록과 서명 이미지를 내려받지 않습니다.
        const existingDates=new Set(await listRecentDailyInspectionDatesFromServer(cutoffKey));
        const legacySignature=savedSignature;
        const signatureVersions=new Map();
        const orderedLocalRecords=[...localRecords].sort((a,b)=>
         String(a.inspectionDate||a.date||'').localeCompare(String(b.inspectionDate||b.date||''))
        );
        for(const localRecord of orderedLocalRecords){
         const recordDate=String(localRecord.inspectionDate||localRecord.date||'').slice(0,10);
         if(!recordDate||recordDate<cutoffKey||existingDates.has(recordDate))continue;
         // 서버에 이미 존재하는 날짜는 건너뛰어 오래된 기기 캐시가 최신 서버 기록을 덮지 않게 합니다.
         const signature=localRecord.driverSignature||legacySignature;
         if(!signature)continue;
         let signatureVersion=signatureVersions.get(signature);
         if(!signatureVersion){
          signatureVersion=await saveDailyInspectionSignatureToServer(signature);
          signatureVersions.set(signature,signatureVersion);
         }
         await saveDailyInspectionRecordToServer(authUser.id,recordDate,localRecord,signatureVersion.signature_id);
         existingDates.add(recordDate);
        }
       }
       markDailyInspectionLegacyMigrationComplete(userId);
       legacySyncDoneRef.current=true;
      })().finally(()=>{
       legacySyncPromiseRef.current=null;
      });
     }
     await legacySyncPromiseRef.current;
    }
    latest=await readDailyInspectionRecordFromServer(date);
    const cloudSignature=await readLatestDailyInspectionSignatureFromServer();
    if(cloudSignature?.signature_data_url)savedSignature=cloudSignature.signature_data_url;
   }catch(error){
    console.warn('[DailyInspection] 서버 기록 조회 실패. 기기 저장 기록을 표시합니다.',error);
   }
  }
  // 날짜/계정이 바뀌었거나 새 입력이 시작된 뒤 도착한 응답은 현재 화면에 적용하지 않습니다.
  if(refreshRequestId!==refreshRequestIdRef.current||formTouchedRef.current)return;
  if(!latest)latest=readDailyInspectionRecord(userId,date);
  setCurrentRecord(latest);
  const cachedIdentity=readSavedDriverIdentity(userId);
  const resolvedDriverName=isCurrentInspectionDate
   ? (currentProfile?.full_name||currentProfile?.display_name||latest?.driverName||cachedIdentity.driverName||'')
   : (latest?.driverName||currentProfile?.full_name||currentProfile?.display_name||cachedIdentity.driverName||'');
  const resolvedVehicleNumber=isCurrentInspectionDate
   ? (currentProfile?.vehicle_number||latest?.vehicleNumber||cachedIdentity.vehicleNumber||'')
   : (latest?.vehicleNumber||currentProfile?.vehicle_number||cachedIdentity.vehicleNumber||'');
  setDriverName(resolvedDriverName);
  setVehicleNumber(resolvedVehicleNumber);
  if(resolvedDriverName||resolvedVehicleNumber){
   saveSavedDriverIdentity(userId,{driverName:resolvedDriverName,vehicleNumber:resolvedVehicleNumber});
  }
  setAnswers(latest?.answers&&typeof latest.answers==='object'?latest.answers:{});
  setActionNotes(latest?.actionNotes||'');
  const resolvedCompanyName=isCurrentInspectionDate
   ? (currentProfile?.transport_company_name??latest?.transportCompanyName??localLatest?.transportCompanyName??cachedCompanyName??'')
   : (latest?.transportCompanyName??currentProfile?.transport_company_name??localLatest?.transportCompanyName??cachedCompanyName??'');
  setTransportCompanyName(resolvedCompanyName);
  if(resolvedCompanyName){
   try{saveSavedTransportCompanyName(userId,resolvedCompanyName);}catch(storageError){console.warn('[DailyInspection] 운송사업자명 캐시 저장 실패:',storageError);}
  }
  setSavedDriverSignature(savedSignature);
  setDriverSignature(latest?.driverSignature||savedSignature||'');
  setSignatureMessage('');
  setIsSaved(Boolean(latest?.completedAt||latest?.updatedAt));
  setCorrectionReason('');
 };
 refreshRecordsRef.current = refreshRecords;
 useEffect(()=>{
  // 새 날짜 또는 계정의 화면을 열 때만 입력 보호 상태를 초기화합니다.
  formTouchedRef.current=false;
  legacySyncDoneRef.current=isDailyInspectionLegacyMigrationComplete(userId);
  legacySyncPromiseRef.current=null;
  refreshRequestIdRef.current+=1;
  refreshRecordsRef.current?.();
  setSaveError('');setSaveNotice('');
 },[userId,date,authUser?.id]);
 useEffect(()=>{
  const handleOnline=()=>{refreshRecordsRef.current?.();};
  window.addEventListener('online',handleOnline);
  return()=>window.removeEventListener('online',handleOnline);
 },[]);
   useEffect(()=>{
  let disposed=false;
  let appStateListener=null;
  CapacitorApp.addListener('appStateChange',({isActive})=>{
   if(isActive&&!savingRecordRef.current)refreshRecordsRef.current?.();
  }).then(handle=>{
   if(disposed)handle.remove();
   else appStateListener=handle;
  }).catch(error=>console.warn('[DailyInspection] 화면 복귀 후 점검 기록 동기화 감지 연결 실패:',error));
  return()=>{
   disposed=true;
   if(appStateListener)appStateListener.remove();
  };
 },[]);
 useEffect(()=>{setSelectedMonth(String(date||'').slice(0,7));},[date]);
 useEffect(()=>{
  const setting=readDailyInspectionReminder(userId);
  setReminderTime(setting.time);
  const parts=getTimePickerParts(setting.time);
  setReminderPeriod(parts.period);
  setReminderHour(parts.hour);
  setReminderMinute(parts.minute);
  setReminderEnabled(setting.enabled);
  setReminderIncludeOffDays(setting.includeOffDays);
  setReminderMessage('');
 },[userId]);

 useEffect(()=>{
  if(!isReminderSettingsOpen)return undefined;
  // 모달이 열릴 때만 저장된 알림 시간 위치로 휠을 초기화해 스크롤 중 위치가 튀지 않도록 합니다.
  const parts=getTimePickerParts(reminderTime);
  const periodIndex=2*PERIOD_OPTIONS.length+(parts.period==='오후'?1:0);
  const hourIndex=2*HOUR_OPTIONS.length+(parts.hour-1);
  const minuteIndex=2*MINUTE_OPTIONS.length+parts.minute;
  setWheelScrollIndexes({period:periodIndex,hour:hourIndex,minute:minuteIndex});
  const frame=window.requestAnimationFrame(()=>{
   if(periodWheelRef.current)periodWheelRef.current.scrollTop=periodIndex*WHEEL_ROW_HEIGHT;
   if(hourWheelRef.current)hourWheelRef.current.scrollTop=hourIndex*WHEEL_ROW_HEIGHT;
   if(minuteWheelRef.current)minuteWheelRef.current.scrollTop=minuteIndex*WHEEL_ROW_HEIGHT;
  });
  return ()=>window.cancelAnimationFrame(frame);
 },[isReminderSettingsOpen,reminderTime]);
 useEffect(()=>{
  if(!selectedMonth)return;
  let active=true;
  setLoadedMonth('');
  const [year,month]=selectedMonth.split('-');
  const refreshMonth=async()=>{
   await hydrateDailyInspectionStorage(userId);
   if(!active)return;
   try{
    if(authUser?.id){
     const records=await listDailyInspectionRecordsFromServer(year,month);
     if(active){
      const localRecords=listDailyInspectionRecords(userId,year,month);
      setMonthRecords(mergeDailyInspectionRecords([records,localRecords],selectedMonth));
      setLoadedMonth(selectedMonth);
      return;
     }
    }
   }catch(error){console.warn('[DailyInspection] 서버 월별 기록 조회 실패:',error);}
   if(active){
    setMonthRecords(mergeDailyInspectionRecords([listDailyInspectionRecords(userId,year,month)],selectedMonth));
    setLoadedMonth(selectedMonth);
   }
  };
  refreshMonth();
  return()=>{active=false;};
 },[userId,selectedMonth,authUser?.id]);

 const answeredCount=useMemo(()=>ALL_ITEMS.filter(item=>['good','bad'].includes(answers[item.id])).length,[answers]);
 const badItems=useMemo(()=>ALL_ITEMS.filter(item=>answers[item.id]==='bad'),[answers]);
 const allAnswered=answeredCount===ALL_ITEMS.length;
 const allGoodSelected=ALL_ITEMS.every(item=>answers[item.id]==='good');
 const currentRecordMatchesSelectedMonth=Boolean(currentRecord&&String(currentRecord.inspectionDate||currentRecord.date||'').startsWith(`${selectedMonth}-`));
 const currentRecordAlreadyInMonthList=monthRecords.some(record=>
  String(record.inspectionDate||record.date||'').slice(0,10)===String(currentRecord?.inspectionDate||currentRecord?.date||'').slice(0,10)
 );
 const selectedMonthRecordCount=monthRecords.length+(currentRecordMatchesSelectedMonth&&!currentRecordAlreadyInMonthList?1:0);
 const profileName=profile?.full_name||profile?.display_name||'';
 const profileVehicleNumber=profile?.vehicle_number||'';
 const profileCompanyName=profile?.transport_company_name||'';
 const hasMissingIdentity=!profileName.trim()||!profileVehicleNumber.trim()||!profileCompanyName.trim();
 const identityChanged=driverName.trim()!==profileName.trim()
  ||vehicleNumber.trim()!==profileVehicleNumber.trim()
  ||transportCompanyName.trim()!==profileCompanyName.trim();
 const canSave=allAnswered&&(badItems.length===0||actionNotes.trim().length>0)&&Boolean(transportCompanyName.trim())&&Boolean(driverName.trim())&&Boolean(vehicleNumber.trim())&&Boolean(driverSignature)&&(!currentRecord||Boolean(correctionReason.trim()));

 const handleTransportCompanyNameChange=(value)=>{
  markFormTouched();
  setTransportCompanyName(value);
  try{saveSavedTransportCompanyName(userId,value);}catch(storageError){console.warn('[DailyInspection] 운송사업자명 임시 저장 실패:',storageError);}
  setIsSaved(false);setSaveError('');setSaveNotice('');
 };
 const chooseAnswer=(id,value)=>{markFormTouched();setAnswers(prev=>({...prev,[id]:value}));setIsSaved(false);setSaveError('');setSaveNotice('');};
 const markAllAsGood=()=>{
  markFormTouched();
  const allGood=Object.fromEntries(ALL_ITEMS.map(item=>[item.id,'good']));
  setAnswers(allGood);
  setIsSaved(false);
  setSaveError('');
  setSaveNotice('');
 };
 const handleSaveSignature=async()=>{
  if(!driverSignature){
   setSignatureMessage('먼저 서명란에 손가락으로 서명해주세요.');
   return;
  }
  try{
   if(authUser?.id){
    const result=await saveDailyInspectionSignatureToServer(driverSignature);
    setSignatureMessage(result.reused?`기존 서명 버전 ${result.version}을 재사용했습니다.`:`새 서명 버전 ${result.version}을 서버에 저장했습니다.`);
   }else{
    setSignatureMessage('로그인 상태가 아니어서 이 기기에만 저장했습니다.');
   }
   saveSavedDriverSignature(userId,driverSignature);
   setSavedDriverSignature(driverSignature);
  }catch(error){
   setSignatureMessage(error.message||'서명을 서버에 저장하지 못했습니다.');
  }
 };
 const handleLoadSavedSignature=()=>{
  if(!savedDriverSignature){
   setSignatureMessage('저장된 서명이 없습니다. 먼저 서명한 뒤 저장해주세요.');
   return;
  }
  markFormTouched();
  setDriverSignature(savedDriverSignature);
  setIsSaved(false);
  setSignatureMessage('저장된 서명을 불러왔습니다.');
 };
 const handleSaveIdentity=async()=>{
  if(!authUser?.id){setProfileSaveError('내정보에 저장하려면 먼저 로그인해주세요.');return;}
  const identity={
   fullName:driverName.trim(),
   transportCompanyName:transportCompanyName.trim(),
   vehicleNumber:vehicleNumber.trim(),
   expectedUpdatedAt:profileIdentityUpdatedAtRef.current,
   queueId:createProfileIdentityQueueId()
  };
  if(!identity.fullName||!identity.transportCompanyName||!identity.vehicleNumber){
   setProfileSaveError('운전자명, 운송사업자명, 차량번호를 모두 입력해주세요.');
   return;
  }
  setIsSavingProfile(true);setProfileSaveError('');setProfileSaveMessage('');
  let profileIdentityQueued=false;
  try{
   saveSavedDriverIdentity(userId,{driverName:identity.fullName,vehicleNumber:identity.vehicleNumber});
   saveSavedTransportCompanyName(userId,identity.transportCompanyName);
   if(!savePendingDailyInspectionProfileIdentity(userId,identity)){
    throw new Error('내 정보 동기화 대기 정보를 기기에 저장하지 못했습니다.');
   }
   profileIdentityQueued=true;
   const result=await saveDailyInspectionProfileIdentityToServer(identity);
   clearPendingDailyInspectionProfileIdentity(userId,identity.queueId);
   let freshProfile=null;
   try{
    freshProfile=await refreshProfile();
   }catch(refreshError){
    console.warn('[DailyInspection] 내 정보 저장 후 최신 프로필을 다시 읽지 못했습니다.',refreshError);
   }
   if(freshProfile)applyFreshProfileIdentity(freshProfile);
   formTouchedRef.current=false;
   setProfileSaveMessage(result.stale
    ? '다른 기기에서 먼저 변경한 내 정보가 유지되어 최신 정보를 불러왔습니다.'
    : '운전자명, 운송사업자명, 차량번호가 내 정보에 저장되었습니다.');
   if(!freshProfile){
    setProfileSaveError('서버 반영은 완료했지만 최신 프로필을 다시 불러오지 못했습니다. 화면을 다시 열어 확인해주세요.');
   }
  }catch(error){
   console.error('[DailyInspection] 내정보 저장 실패:',error);
   setProfileSaveError(profileIdentityQueued
    ? '내 정보 서버 반영을 대기 중입니다. 인터넷 연결 후 자동으로 다시 시도합니다.'
    : (error.message||'내 정보 동기화 대기 정보를 기기에 저장하지 못했습니다. 다시 저장해주세요.'));
  }finally{setIsSavingProfile(false);}
 };

 const handleSave=async()=>{
  if(!canSave || savingRecordRef.current)return;
  savingRecordRef.current=true;
  setIsSavingRecord(true);
  setSaveError('');
  setSaveNotice('');
  const normalizedCompanyName=transportCompanyName.trim();
  const normalizedName=driverName.trim(),normalizedVehicle=vehicleNumber.trim();
  const profileIdentity={
   fullName:normalizedName,
   transportCompanyName:normalizedCompanyName,
   vehicleNumber:normalizedVehicle,
   expectedUpdatedAt:profileIdentityUpdatedAtRef.current,
   queueId:createProfileIdentityQueueId()
  };
  let profileIdentityQueued=false;
  try{
   const payload={
    answers:Object.fromEntries(ALL_ITEMS.map(item=>[item.id,answers[item.id]])),actionNotes:badItems.length>0?actionNotes.trim():'',transportCompanyName:normalizedCompanyName,driverName:normalizedName,vehicleNumber:normalizedVehicle,
    driverSignature,correctionReason:correctionReason.trim(),supersedesId:currentRecord?.id||null,
    isNotOperated:false,completed:true
   };

   // 점검 기록과 계정 프로필 변경분을 각각 기기에 먼저 보존합니다.
   saveSavedDriverIdentity(userId,{driverName:normalizedName,vehicleNumber:normalizedVehicle});
   try{saveSavedTransportCompanyName(userId,normalizedCompanyName);}catch(storageError){
    console.warn('[DailyInspection] 운송사업자명 캐시 저장 실패:',storageError);
   }
   if(authUser?.id&&isCurrentInspectionDate){
    profileIdentityQueued=savePendingDailyInspectionProfileIdentity(userId,profileIdentity);
    if(!profileIdentityQueued){
     console.warn('[DailyInspection] 내 정보 동기화 대기 정보를 기기에 저장하지 못했습니다.');
     setProfileSaveError('내 정보 동기화 대기 정보를 저장하지 못했습니다. 인터넷 연결 상태를 확인해주세요.');
    }
   }

   // 네트워크 대기나 이전 기록 동기화보다 현재 점검표의 기기 저장을 우선합니다.
   let localRecord=null;
   let localSaveError=null;
   try{
    localRecord=await saveDailyInspectionRecord(
     userId,
     date,
     payload,
     authUser?.id?{storageMode:'device-pending',syncStatus:'pending'}:undefined
    );
   }catch(storageError){
    localSaveError=storageError;
    console.warn('[DailyInspection] 기기 임시 저장 실패:',storageError);
   }

   let record=localRecord;
   if(localRecord){
    try{
     saveSavedDriverSignature(userId,driverSignature);
     setSavedDriverSignature(driverSignature);
    }catch(signatureStorageError){
     console.warn('[DailyInspection] 서명 기기 캐시 저장 실패:',signatureStorageError);
    }

    // 기기 저장이 끝난 즉시 화면에 완료 상태를 표시합니다.
    setCurrentRecord(localRecord);
    setIsSaved(true);
    setCorrectionReason('');
    setActionNotes(payload.actionNotes);
    if(authUser?.id){
     setSaveNotice('점검 내용은 휴대폰에 먼저 저장했습니다. 서버 동기화 중입니다.');
    }
   }

   if(authUser?.id){
    try{
     // 이미 진행 중인 이전 기록 동기화만 기다립니다. 현재 기록은 기기에 먼저 저장된 상태입니다.
     await waitForDailyInspectionSync(userId, authUser.id);

     const signatureVersion=await saveDailyInspectionSignatureToServer(driverSignature);
     const serverRecord=await saveDailyInspectionRecordToServer(authUser.id,date,payload,signatureVersion.signature_id);
     record=serverRecord;
     if(localRecord)markDailyInspectionRecordSynced(userId,date,serverRecord,localRecord);
     setCurrentRecord(serverRecord);
     setIsSaved(true);
     setSaveNotice('');
    }catch(syncError){
     console.warn('[DailyInspection] 서버 연결 실패. 점검 기록은 기기에 보관합니다.',syncError);
     if(!localRecord){
      throw new Error(`기기 저장에 실패했고 서버 저장도 완료하지 못했습니다. 저장 공간과 인터넷 연결을 확인해주세요. (${localSaveError?.message||syncError.message||'저장 실패'})`);
     }
     record={...localRecord,storageMode:'device-pending',syncStatus:'pending'};
     setCurrentRecord(record);
     setIsSaved(true);
     setSaveNotice('점검 내용은 휴대폰에 저장했습니다. 인터넷 연결이 복구되면 서버로 자동 동기화됩니다.');
    }
   }else if(!localRecord){
    throw localSaveError||new Error('점검 기록을 기기에 저장하지 못했습니다.');
   }

   if(!record)throw new Error('점검 기록을 저장하지 못했습니다.');
   try{saveSavedTransportCompanyName(userId,normalizedCompanyName);}catch(storageError){console.warn('[DailyInspection] 운송사업자명 자동 저장 실패:',storageError);}

   // 기록 저장 완료를 기다리는 추가 조회 대신 기존 월별 목록에 기기 이력과 저장 결과를 먼저 병합합니다.
   const targetMonth=selectedMonth;
   const [selectedYear,selectedMonthNumber]=targetMonth.split('-');
   const localMonthRecords=listDailyInspectionRecords(userId,selectedYear,selectedMonthNumber);
   setMonthRecords(prev=>mergeDailyInspectionRecords([prev,localMonthRecords,[record]],targetMonth));
   if(authUser?.id&&record.storageMode==='server'){
    listDailyInspectionRecordsFromServer(selectedYear,selectedMonthNumber)
     .then(cloudRecords=>{
      if(selectedMonthRef.current!==targetMonth)return;
      const latestLocalRecords=listDailyInspectionRecords(userId,selectedYear,selectedMonthNumber);
      setMonthRecords(mergeDailyInspectionRecords([cloudRecords,latestLocalRecords,[record]],targetMonth));
     })
     .catch(listError=>{
      console.warn('[DailyInspection] 저장 후 월별 서버 기록 조회 실패:',listError);
      if(selectedMonthRef.current!==targetMonth)return;
      const latestLocalRecords=listDailyInspectionRecords(userId,selectedYear,selectedMonthNumber);
      setMonthRecords(prev=>mergeDailyInspectionRecords([prev,latestLocalRecords,[record]],targetMonth));
     });
   }

   // 프로필 반영은 점검 기록과 별도 재시도 큐로 관리합니다.
   if(authUser?.id&&isCurrentInspectionDate){
    setIsSavingProfile(true);
    try{
     const profileSyncResult=await saveDailyInspectionProfileIdentityToServer(profileIdentity);
     clearPendingDailyInspectionProfileIdentity(userId,profileIdentity.queueId);
     let freshProfile=null;
     try{
      freshProfile=await refreshProfile();
     }catch(refreshError){
      console.warn('[DailyInspection] 점검표 저장 후 최신 프로필을 다시 읽지 못했습니다.',refreshError);
     }
     if(freshProfile)applyFreshProfileIdentity(freshProfile);
     setProfileSaveMessage(profileSyncResult.stale
      ? '다른 기기에서 먼저 변경한 내 정보가 유지되어 최신 정보를 불러왔습니다.'
      : '운전자명, 운송사업자명, 차량번호가 내 정보에 자동 반영되었습니다.');
     setProfileSaveError('');
     if(!freshProfile){
      setProfileSaveError('서버 반영은 완료했지만 최신 프로필을 다시 불러오지 못했습니다. 화면을 다시 열어 확인해주세요.');
     }
    }catch(profileError){
     console.warn('[DailyInspection] 내정보 자동 동기화를 대기열에 보관합니다.',profileError);
     setProfileSaveError(profileIdentityQueued
      ? '내 정보는 인터넷 연결 후 자동으로 다시 동기화됩니다. 점검 기록은 별도로 저장되었습니다.'
      : '점검 기록은 저장했지만 내 정보 서버 반영에 실패했고, 재시도 대기 정보도 기기에 저장하지 못했습니다. 인터넷 연결 후 내 정보를 다시 저장해주세요.');
    }finally{
     setIsSavingProfile(false);
    }
   }
   onSaved?.(record);
   formTouchedRef.current=false;
   refreshRequestIdRef.current+=1;
  }catch(error){
   console.error('[DailyInspection] 점검 기록 저장 실패:',error);
   setSaveError(error.message||'점검 기록을 저장하지 못했습니다.');
  }finally{
   savingRecordRef.current=false;
   setIsSavingRecord(false);
  }
 };
 const openReminderSettings=()=>{
  const parts=getTimePickerParts(reminderTime);
  setReminderPeriod(parts.period);
  setReminderHour(parts.hour);
  setReminderMinute(parts.minute);
  setReminderMessage('');
  setIsReminderSettingsOpen(true);
 };
 const selectWheelValue=(wheelRef,index,setValue,options,wheelKey)=>{
  const valueIndex=index%options.length;
  setValue(options[valueIndex]);
  setWheelScrollIndexes(prev=>({...prev,[wheelKey]:index}));
  if(wheelRef.current)wheelRef.current.scrollTo({top:index*WHEEL_ROW_HEIGHT,behavior:'smooth'});
 };
 const handleWheelScroll=(event,options,setValue,wheelKey)=>{
  const rawIndex=Math.round(event.currentTarget.scrollTop/WHEEL_ROW_HEIGHT);
  const valueIndex=((rawIndex%options.length)+options.length)%options.length;
  const shouldRecenter=rawIndex<Math.floor(options.length/2)||rawIndex>options.length*4.5;
  const centeredIndex=shouldRecenter?2*options.length+valueIndex:rawIndex;
  setValue(options[valueIndex]);
  setWheelScrollIndexes(prev=>({...prev,[wheelKey]:centeredIndex}));
  if(shouldRecenter){
   const wheel=event.currentTarget;
   window.requestAnimationFrame(()=>{
    if(wheel)wheel.scrollTop=centeredIndex*WHEEL_ROW_HEIGHT;
   });
  }
 };

 const handleEnableReminder=async()=>{
  if(isSavingReminder)return;
  const selectedTime=formatReminderTime(reminderPeriod,reminderHour,reminderMinute);
  setIsSavingReminder(true);setReminderMessage('');
  try{
   await enableDailyInspectionReminder(userId,selectedTime,{
    includeOffDays:reminderIncludeOffDays,
    offDates:reminderOffDates
   });
   setReminderTime(selectedTime);
   setReminderEnabled(true);
   setReminderMessage(reminderIncludeOffDays
    ? `매일 ${formatReminderTimeLabel(selectedTime)}에 업무 전 점검 알림이 울립니다.`
    : `휴무일을 제외하고 ${formatReminderTimeLabel(selectedTime)}에 점검 알림이 울립니다.`);
   setIsReminderSettingsOpen(false);
  }catch(error){
   setReminderMessage(error.message||'알림을 설정하지 못했습니다.');
  }finally{setIsSavingReminder(false);}
 };
 const handleDisableReminder=async()=>{
  if(isSavingReminder)return;
  setIsSavingReminder(true);setReminderMessage('');
  try{
   await disableDailyInspectionReminder(userId,reminderTime);
   setReminderEnabled(false);
   setReminderMessage('일상점검 알림을 껐습니다.');
  }catch(error){setReminderMessage(error.message||'알림을 끄지 못했습니다.');}
  finally{setIsSavingReminder(false);}
 };
 const openMonthPicker=()=>{
  setMonthPickerYear(Number(selectedMonth.slice(0,4))||new Date().getFullYear());
  setIsMonthPickerOpen(true);
 };

 const changeSelectedMonth=(delta)=>{
  if(!selectedMonth)return;
  const [year,month]=selectedMonth.split('-').map(Number);
  const next=new Date(year,month-1+delta,1);
  setSelectedMonth(`${next.getFullYear()}-${String(next.getMonth()+1).padStart(2,'0')}`);
 };
 const handlePrint=()=>{
  try{
   const [year,month]=selectedMonth.split('-');
   // 월별 서버 기록은 화면 진입·월 변경 시 이미 조회하므로 버튼을 누를 때 중복 요청하지 않습니다.
   // 기기 기록도 합쳐 오프라인 대기본과 방금 저장한 최신본을 우선 반영합니다.
   const localRecords=listDailyInspectionRecords(userId,year,month);
   const uniqueRecords=mergeDailyInspectionRecords([
    monthRecords,
    localRecords,
    currentRecord?[currentRecord]:[]
   ],selectedMonth);
   if(!uniqueRecords.length){setSaveError('선택한 달에 저장된 점검 기록이 없습니다.');return;}
   printDailyInspectionMonth(uniqueRecords,year,Number(month));
  }catch(error){setSaveError(error.message||'PDF 미리보기를 열지 못했습니다.');}
 };

 const dark=Boolean(isDarkMode);
 const panelClass=dark?'bg-slate-800 border-slate-700 text-slate-100':'bg-white border-slate-200 text-slate-900';
 const mutedClass=dark?'text-slate-400':'text-slate-500';
 const fieldClass=`mt-1 w-full min-w-0 rounded-lg border px-2.5 py-2 text-sm ${dark?'bg-slate-900 border-slate-600 text-white':'bg-white border-slate-300 text-slate-900'}`;

 return <div className="w-full max-w-3xl mx-auto px-2 sm:px-4 pb-8">
  <div className={`flex items-center gap-2 mb-4 ${isAndroid ? 'pt-1' : 'pt-2'}`}>
   <button type="button" onClick={onBack} aria-label="뒤로" className={`p-2 rounded-full ${dark?'hover:bg-slate-800 text-slate-200':'hover:bg-slate-100 text-slate-700'}`}><ArrowLeft size={22}/></button>
   <div className="min-w-0 flex-1"><h2 className="text-lg sm:text-xl font-black break-keep">일상점검표</h2><p className={`mt-0.5 text-xs ${mutedClass}`}>{formatDateLabel(date)}</p></div>
   <button type="button" onClick={openReminderSettings} aria-label="알림 설정" title="알림 설정" aria-expanded={isReminderSettingsOpen} className={`relative flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-sm font-bold ${dark?'border-slate-600 bg-slate-800 text-slate-100 hover:bg-slate-700':'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
    <Bell size={18}/>
    <span>알림</span>
    {reminderEnabled&&<span className="absolute right-2 top-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500"/>}
   </button>
  </div>

    

<section className={`rounded-2xl border p-3 mb-3 ${panelClass}`}>
   <div className="grid grid-cols-3 gap-1.5">
    <label className="flex w-full min-w-0 flex-col items-stretch text-center text-[11px] font-semibold">
     <span className="mb-1 text-center whitespace-nowrap">운전자명</span>
     <input value={driverName} onChange={e=>{markFormTouched();setDriverName(e.target.value);}} maxLength={60} placeholder="이름" className={`${fieldClass} block w-full !mt-1 !px-1.5 text-center text-xs`} style={{textAlign:"center"}}/>
    </label>
    <label className="flex w-full min-w-0 flex-col items-stretch text-center text-[11px] font-semibold">
     <span className="mb-1 text-center whitespace-nowrap">운송사업자명</span>
     <input value={transportCompanyName} onChange={e=>handleTransportCompanyNameChange(e.target.value)} maxLength={100} placeholder="사업자명" className={`${fieldClass} block w-full !mt-1 !px-1.5 text-center text-xs`} style={{textAlign:"center"}}/>
    </label>
    <label className="flex w-full min-w-0 flex-col items-stretch text-center text-[11px] font-semibold">
     <span className="mb-1 text-center whitespace-nowrap">차량번호</span>
     <input value={vehicleNumber} onChange={e=>{markFormTouched();setVehicleNumber(e.target.value);}} maxLength={30} placeholder="차량번호" className={`${fieldClass} block w-full !mt-1 !px-1.5 text-center text-xs`} style={{textAlign:"center"}}/>
    </label>
   </div>
   {isCurrentInspectionDate&&(hasMissingIdentity||identityChanged)&&<div className="mt-3">
    <p className={`mb-2 text-xs ${mutedClass}`}>점검 완료 저장 시 운전자명, 운송사업자명, 차량번호가 로그인 계정의 내 정보에 자동 반영됩니다.</p>
    <button type="button" onClick={handleSaveIdentity} disabled={!authUser?.id||!driverName.trim()||!transportCompanyName.trim()||!vehicleNumber.trim()||isSavingProfile} className="w-full rounded-lg bg-blue-600 px-3 py-2.5 text-sm font-bold text-white disabled:opacity-40">{isSavingProfile?'내정보 저장 중...':'입력한 정보를 내정보에 저장'}</button>
    {!authUser?.id&&<p className={`mt-2 text-xs ${mutedClass}`}>로그인하면 입력한 정보를 내정보에 저장할 수 있습니다.</p>}
   </div>}
   {profileSaveMessage&&<p className="mt-2 text-xs font-semibold text-emerald-600">{profileSaveMessage}</p>}
   {profileSaveError&&<p className="mt-2 text-xs text-red-500">{profileSaveError}</p>}
   {scheduleStatus==='off'&&<p className="mt-3 text-xs text-slate-500">오늘은 근무표상 휴무일입니다. 차량을 운행하지 않는다면 점검 기록을 남기지 않아도 됩니다.</p>}
   {scheduleStatus==='pending'&&<p className="mt-3 text-xs text-amber-600">오늘 근무표가 아직 확정되지 않았습니다. 실제 운행한다면 운행 전에 점검하세요.</p>}
  </section>

  <section className={`rounded-2xl border p-3 mb-3 ${panelClass}`}>
   <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2"><ClipboardCheck size={18} className="text-blue-500"/><h3 className="font-black">차량 점검 항목</h3></div><span className="text-sm font-bold tabular-nums">{answeredCount}/{ALL_ITEMS.length}</span></div>
   <div className={`mt-2 h-1.5 rounded-full overflow-hidden ${dark?'bg-slate-700':'bg-slate-100'}`}><div className="h-full rounded-full bg-blue-500 transition-all" style={{width:`${answeredCount/ALL_ITEMS.length*100}%`}}/></div>
  </section>

  {INSPECTION_GROUPS.map((group,groupIndex)=><section key={group.title} className={`rounded-2xl border p-3 mb-3 ${panelClass}`}>
   <h3 className="font-black text-base sm:text-lg mb-3">{groupIndex+1}. {group.title}</h3>
   {group.items.map((item,itemIndex)=>{
    const answer=answers[item.id];
    const itemNumber=`${groupIndex+1}-${itemIndex+1}`;
    return <div key={item.id} className="py-3 border-t first:border-t-0 border-slate-200 dark:border-slate-700">
     <p className="w-full min-w-0 whitespace-normal break-words text-[16px] sm:text-lg font-semibold leading-7">
      <span className="mr-2 font-black text-blue-600 dark:text-blue-400">{itemNumber}</span>{item.label}
     </p>
     <div className="grid grid-cols-2 gap-1.5 mt-2">
      <button type="button" onClick={()=>chooseAnswer(item.id,'good')} aria-pressed={answer==='good'} className={`h-10 min-h-0 min-w-0 w-full rounded-lg border px-2 py-1.5 text-[15px] font-black leading-none whitespace-nowrap ${answer==='good'?'border-emerald-500 bg-emerald-500 text-white':dark?'border-slate-600 text-slate-200':'border-slate-300 text-slate-700'}`}>○ 양호</button>
      <button type="button" onClick={()=>chooseAnswer(item.id,'bad')} aria-pressed={answer==='bad'} className={`h-10 min-h-0 min-w-0 w-full rounded-lg border px-2 py-1.5 text-[15px] font-black leading-none whitespace-nowrap ${answer==='bad'?'border-red-500 bg-red-500 text-white':dark?'border-slate-600 text-slate-200':'border-slate-300 text-slate-700'}`}>× 불량</button>
     </div>
    </div>;
   })}
  </section>)}

  <button type="button" onClick={markAllAsGood} aria-pressed={allGoodSelected} className={`w-full min-h-[50px] rounded-xl border-2 px-4 py-3 mb-3 text-base font-black transition-colors ${allGoodSelected?'border-emerald-600 bg-emerald-600 text-white shadow-sm':'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'}`}>
   {allGoodSelected?'✓ 모두 양호 선택됨':'모두 양호로 선택'}
  </button>

  {badItems.length>0&&<section className={`rounded-2xl border p-3 mb-3 ${panelClass}`}>
   <label htmlFor="daily-inspection-action-notes" className="block font-black text-sm">불량상태 조치 기록 <span className={`ml-1 text-xs font-medium ${mutedClass}`}>불량 항목이 있을 때 필수</span></label>
   <textarea id="daily-inspection-action-notes" value={actionNotes} onChange={e=>{markFormTouched();setActionNotes(e.target.value);setIsSaved(false);setSaveNotice('');}} rows={3} placeholder="(예시) 00일 창닦이기 불량 － 00일 창닦이기 교체" className={`mt-2 w-full rounded-lg border p-3 text-sm ${dark?'bg-slate-900 border-slate-600 text-white':'bg-white border-slate-300 text-slate-900'}`}/> 

   <p className="mt-2 text-xs text-red-500">불량 항목 {badItems.length}개가 있습니다. 조치 내용까지 입력해야 완료 처리됩니다.</p>
  </section>}

  <section className={`rounded-2xl border p-3 mb-3 ${panelClass}`}>
   <h3 className="font-black text-sm mb-3">전자서명</h3>
   <div className="mb-3"><SignaturePad value={driverSignature} onChange={v=>{markFormTouched();setDriverSignature(v);setIsSaved(false);setSignatureMessage('');setSaveNotice('');}} label="운전자(점검자) 자필 서명" isDarkMode={dark}/></div>
   <div className="grid grid-cols-2 gap-2">
    <button type="button" onClick={handleSaveSignature} disabled={!driverSignature} className="min-h-10 rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-40">서명 저장</button>
    <button type="button" onClick={handleLoadSavedSignature} disabled={!savedDriverSignature} className={`min-h-10 rounded-lg border px-3 py-2 text-sm font-bold disabled:opacity-40 ${dark?'border-slate-600 text-slate-200':'border-slate-300 text-slate-700'}`}>서명 불러오기</button>
   </div>
   <p className={`mt-2 text-xs leading-5 ${mutedClass}`}>{savedDriverSignature?'저장된 서명이 있습니다. 새 점검을 열면 자동으로 불러옵니다.':'한 번 서명을 저장하면 다음 점검부터 자동으로 사용할 수 있습니다.'}</p>
   {signatureMessage&&<p className="mt-2 text-xs font-semibold text-blue-600 dark:text-blue-300">{signatureMessage}</p>}
  </section>

  {currentRecord&&<section className={`rounded-2xl border p-3 mb-3 ${panelClass}`}>
   <h3 className="font-black text-sm">기존 완료 기록 수정</h3>
   <p className={`mt-1 text-xs ${mutedClass}`}>같은 날짜로 다시 저장하면 이전 점검 기록은 삭제되고 최신 기록 하나만 남습니다. 변경 사유를 입력해주세요.</p>
   <label className="block mt-2 text-xs">정정 사유(필수)<textarea value={correctionReason} onChange={e=>{markFormTouched();setCorrectionReason(e.target.value);}} rows={2} placeholder="정정이 필요한 이유를 입력하세요." className={fieldClass}/></label>
  </section>}

  {saveNotice&&<p className="mb-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 p-3 text-sm text-amber-700 dark:text-amber-300">{saveNotice}</p>}
  {saveError&&<p className="mb-3 rounded-lg bg-red-50 dark:bg-red-950/30 p-3 text-sm text-red-600">{saveError}</p>}
  {isSaved&&<p className="mb-3 flex items-center gap-2 text-sm font-semibold text-emerald-600"><CheckCircle2 size={17}/> {currentRecord?.syncStatus==='pending'?'점검 기록이 휴대폰에 저장되었으며 서버 동기화를 기다리고 있습니다.':(['server','server-cache'].includes(currentRecord?.storageMode)?'점검 기록이 서버에 저장되어 있습니다.':'점검 기록이 이 기기에 저장되어 있습니다.')}</p>}
  <button type="button" onClick={handleSave} disabled={!canSave||isSavingRecord} className="w-full rounded-xl bg-blue-600 py-3.5 text-sm font-black text-white disabled:opacity-40">{isSavingRecord?'저장 중...':currentRecord?'기존 기록 덮어쓰기':'점검 완료 저장'}</button>
  {!canSave&&<p className={`mt-2 text-center text-xs ${mutedClass}`}>운송사업자명, 모든 점검 항목, 운전자 서명 및 필수 조치·정정 내용을 입력해야 저장됩니다.</p>}
  {currentRecord&&<p className={`mt-2 text-center text-xs ${mutedClass}`}>최근 저장 시각: {formatTimestamp(currentRecord.completedAt||currentRecord.updatedAt)} · 같은 날짜 기록은 최신본 1건만 보관</p>}

  <section className={`rounded-2xl border p-3 mt-5 ${panelClass}`}>
   <div className="flex items-center justify-between gap-2 mb-3">
    <div className="flex items-center gap-2"><History size={17}/><h3 className="font-black text-sm">월별 기록 및 출력</h3></div>
    <span className={`rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${dark?'bg-slate-700 text-slate-200':'bg-slate-100 text-slate-600'}`}>{selectedMonthRecordCount}건</span>
   </div>
   <div className={`flex items-center gap-2 rounded-xl border p-2 ${dark?'border-slate-700 bg-slate-900/70':'border-slate-200 bg-slate-50'}`}>
    <button type="button" onClick={()=>changeSelectedMonth(-1)} aria-label="이전 달" className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${dark?'bg-slate-800 text-slate-200':'bg-white text-slate-700 shadow-sm'}`}><ChevronLeft size={19}/></button>
    <button type="button" onClick={openMonthPicker} aria-label="출력할 월 선택" className={`flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-2 text-sm font-bold tabular-nums ${dark?'text-white':'text-slate-900'}`}>
     <CalendarDays size={16} className={mutedClass}/>
     <span>{selectedMonth.slice(0,4)}년 {Number(selectedMonth.slice(5,7))}월</span>
    </button>
    <button type="button" onClick={()=>changeSelectedMonth(1)} aria-label="다음 달" className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${dark?'bg-slate-800 text-slate-200':'bg-white text-slate-700 shadow-sm'}`}><ChevronRight size={19}/></button>
   </div>
   <button type="button" onClick={handlePrint} disabled={!selectedMonthRecordCount||loadedMonth!==selectedMonth} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-slate-800 px-3 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40 dark:bg-blue-600"><Printer size={17}/> {loadedMonth!==selectedMonth?'기록 불러오는 중...':`${selectedMonth.replace('-', '년 ')}월 PDF 미리보기 · 저장/공유`}</button>
   <p className={`mt-2 text-center text-xs leading-5 ${mutedClass}`}>선택한 월의 점검 기록 {selectedMonthRecordCount}건을 공식 서식 PDF로 저장하거나 공유합니다.</p>
  </section>

  <section className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
   <p className="text-xs font-bold">점검기록 보관 안내</p>
   <p className="mt-1 text-xs leading-5">국토교통부 회신에 따르면, 「화물자동차 운수사업법 시행규칙」 제22조제3호에 따른 별지 제14호의5 서식으로 점검한 후 그 내용을 담은 전자문서 등을 활용하는 것은 위법하지 않습니다. 점검 기록은 유실되지 않도록 안전하게 보관·관리해 주세요. 필요할 때는 월별 점검표를 PDF로 저장하거나 공유해 별도로 보관할 수 있습니다.</p>
  </section>
  <p className={`mt-3 text-center text-[11px] leading-5 ${mutedClass}`}>로그인 상태에서는 점검 기록이 서버에 저장됩니다. 인터넷이 끊기면 휴대폰에 먼저 보관하고 연결이 복구되면 동기화합니다. 비로그인 상태의 기록은 이 기기에 저장됩니다.</p>
  {isReminderSettingsOpen&&<div className={`fixed inset-0 z-[10050] flex min-h-[100dvh] flex-col ${dark?'bg-black text-white':'bg-[#f4f4f5] text-[#202124]'}`}>
   <header className="flex items-center justify-between gap-3 px-5 pb-3 pt-[calc(env(safe-area-inset-top)+2rem)]">
    <div className="min-w-0">
     <h3 className="text-lg font-black">알림 시간 설정</h3>
     <span className={`mt-2 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold ${reminderEnabled?'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300':'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300'}`}>
      <span className={`h-2 w-2 rounded-full ${reminderEnabled?'bg-emerald-500':'bg-red-500'}`}/>
      {reminderEnabled?'현재 알림이 켜져 있습니다.':'현재 알림이 꺼져 있습니다.'}
     </span>
    </div>
    <button type="button" onClick={()=>setIsReminderSettingsOpen(false)} aria-label="알림 시간 설정 닫기" className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${dark?'text-zinc-300 hover:bg-zinc-800':'text-zinc-600 hover:bg-zinc-200'}`}><X size={22}/></button>
   </header>
   <main className="flex flex-1 items-center justify-center px-3">
    <div className="mx-auto w-full max-w-xl">
     <div className="grid items-center" style={{gridTemplateColumns:'1.15fr 0.72fr 0.16fr 1fr'}}>
      <div ref={periodWheelRef} onScroll={e=>handleWheelScroll(e,PERIOD_OPTIONS,setReminderPeriod,'period')} className={`h-[264px] min-w-0 overflow-y-auto snap-y snap-mandatory overscroll-contain ${dark?'bg-black':'bg-[#f4f4f5]'}`} style={{paddingTop:WHEEL_ROW_HEIGHT,paddingBottom:WHEEL_ROW_HEIGHT,scrollbarWidth:'none'}}>
       {PERIOD_WHEEL_OPTIONS.map((value,index)=>{
        const centeredIndex=wheelScrollIndexes.period;
        const selected=centeredIndex===index;
        return <button key={index} type="button" onClick={()=>selectWheelValue(periodWheelRef,index,setReminderPeriod,PERIOD_OPTIONS,'period')} className={`flex h-[88px] w-full snap-center items-center justify-center whitespace-nowrap font-bold tracking-tight ${selected?'text-[clamp(2.5rem,8vw,4.6rem)] text-black dark:text-white':'text-[clamp(1.9rem,6.4vw,3.5rem)] text-[#d2d2d6] dark:text-zinc-600'}`}>{value}</button>;
       })}
      </div>
      <div ref={hourWheelRef} onScroll={e=>handleWheelScroll(e,HOUR_OPTIONS,setReminderHour,'hour')} className={`h-[264px] min-w-0 overflow-y-auto snap-y snap-mandatory overscroll-contain ${dark?'bg-black':'bg-[#f4f4f5]'}`} style={{paddingTop:WHEEL_ROW_HEIGHT,paddingBottom:WHEEL_ROW_HEIGHT,scrollbarWidth:'none'}}>
       {HOUR_WHEEL_OPTIONS.map((value,index)=>{
        const centeredIndex=wheelScrollIndexes.hour;
        const selected=centeredIndex===index;
        return <button key={index} type="button" onClick={()=>selectWheelValue(hourWheelRef,index,setReminderHour,HOUR_OPTIONS,'hour')} className={`flex h-[88px] w-full snap-center items-center justify-center font-medium tabular-nums ${selected?'text-[clamp(3.5rem,11vw,5.5rem)] text-black dark:text-white':'text-[clamp(2.7rem,8vw,4.4rem)] text-[#d2d2d6] dark:text-zinc-600'}`}>{value}</button>;
       })}
      </div>
      <div className={`flex h-[264px] items-center justify-center pb-1 text-[clamp(2.8rem,8vw,4.5rem)] font-medium ${dark?'text-white':'text-[#202124]'}`}>:</div>
      <div ref={minuteWheelRef} onScroll={e=>handleWheelScroll(e,MINUTE_OPTIONS,setReminderMinute,'minute')} className={`h-[264px] min-w-0 overflow-y-auto snap-y snap-mandatory overscroll-contain ${dark?'bg-black':'bg-[#f4f4f5]'}`} style={{paddingTop:WHEEL_ROW_HEIGHT,paddingBottom:WHEEL_ROW_HEIGHT,scrollbarWidth:'none'}}>
       {MINUTE_WHEEL_OPTIONS.map((value,index)=>{
        const centeredIndex=wheelScrollIndexes.minute;
        const selected=centeredIndex===index;
        return <button key={index} type="button" onClick={()=>selectWheelValue(minuteWheelRef,index,setReminderMinute,MINUTE_OPTIONS,'minute')} className={`flex h-[88px] w-full snap-center items-center justify-center font-medium tabular-nums ${selected?'text-[clamp(3.1rem,10vw,5rem)] text-black dark:text-white':'text-[clamp(2.3rem,7.5vw,4rem)] text-[#d2d2d6] dark:text-zinc-600'}`}>{String(value).padStart(2,'0')}</button>;
       })}
      </div>
     </div>
     <p className={`mt-5 text-center text-sm font-semibold tabular-nums ${dark?'text-zinc-300':'text-zinc-600'}`}>{reminderPeriod} {reminderHour}시 {String(reminderMinute).padStart(2,'0')}분</p>
     <p className={`mt-2 text-center text-xs ${dark?'text-zinc-500':'text-zinc-500'}`}>{reminderIncludeOffDays?'매일 설정한 시간에 알림을 보냅니다.':'휴무일에는 알림을 건너뜁니다.'}</p>
    </div>
   </main>
   <footer className="px-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] pt-3">
    <label className={`mb-3 flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold ${dark?'border-zinc-700 bg-zinc-900 text-zinc-100':'border-zinc-200 bg-white text-zinc-800'}`}>
     <input type="checkbox" className="h-5 w-5 shrink-0 accent-blue-600" checked={reminderIncludeOffDays} onChange={event=>setReminderIncludeOffDays(event.target.checked)}/>
     <span>휴무날에도 알림을 받겠습니까?</span>
    </label>
    {reminderMessage&&<p className={`mb-3 text-center text-xs font-semibold ${reminderMessage.includes('알림이 울립니다')?'text-emerald-600 dark:text-emerald-400':'text-red-500'}`}>{reminderMessage}</p>}
    {reminderEnabled&&<button type="button" onClick={handleDisableReminder} disabled={isSavingReminder} className={`mb-2 w-full rounded-xl py-2.5 text-sm font-semibold ${dark?'text-zinc-400':'text-zinc-500'} disabled:opacity-50`}>알림 끄기</button>}
    <button type="button" onClick={handleEnableReminder} disabled={isSavingReminder} className="h-14 w-full rounded-2xl bg-blue-600 text-base font-black text-white shadow-sm disabled:opacity-50">{isSavingReminder?'저장 중...':'저장'}</button>
   </footer>
  </div>}
  {isMonthPickerOpen&&<div className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/50 p-4" onClick={()=>setIsMonthPickerOpen(false)}>
   <div role="dialog" aria-modal="true" aria-label="월 선택" className={`w-full max-w-sm rounded-2xl p-4 shadow-2xl ${dark?'bg-slate-800 text-white':'bg-white text-slate-900'}`} onClick={e=>e.stopPropagation()}>
    <div className="mb-4 flex items-center justify-between gap-3">
     <button type="button" onClick={()=>setMonthPickerYear(y=>y-1)} aria-label="이전 연도" className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-100"><ChevronLeft size={18}/></button>
     <div className="text-base font-black tabular-nums">{monthPickerYear}년</div>
     <button type="button" onClick={()=>setMonthPickerYear(y=>y+1)} aria-label="다음 연도" className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-100"><ChevronRight size={18}/></button>
    </div>
    <div className="grid grid-cols-3 gap-2">
     {Array.from({length:12},(_,index)=>index+1).map(month=>{
      const value=`${monthPickerYear}-${String(month).padStart(2,'0')}`;
      const selected=value===selectedMonth;
      return <button key={month} type="button" onClick={()=>{setSelectedMonth(value);setIsMonthPickerOpen(false);}} className={`h-11 rounded-lg text-sm font-bold ${selected?'bg-blue-600 text-white':dark?'bg-slate-700 text-slate-100':'bg-slate-100 text-slate-700'}`}>{month}월</button>;
     })}
    </div>
    <button type="button" onClick={()=>setIsMonthPickerOpen(false)} className={`mt-4 h-10 w-full rounded-lg text-sm font-semibold ${dark?'bg-slate-700 text-slate-100':'bg-slate-100 text-slate-700'}`}>닫기</button>
   </div>
  </div>}
 </div>;
};
export default DailyInspectionView;
