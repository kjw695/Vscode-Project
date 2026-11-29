import React, { useState, useMemo } from 'react';
import { ChevronLeft, ListChecks, Calendar, CreditCard, AlertCircle, ChevronRight, CheckCircle2 } from 'lucide-react';

const InstallmentManagePage = ({ entries = [], isDarkMode, onBack, onDeleteEntries }) => {
    const [deleteModal, setDeleteModal] = useState(null); // { group: object, isOpen: boolean }
    const [activeTab, setActiveTab] = useState('progress'); // ✨ 탭 상태 추가 ('progress' | 'completed')
    const [selectedEntryIds, setSelectedEntryIds] = useState([]);
    const [isDeletingEntries, setIsDeletingEntries] = useState(false);
    const [deleteSuccess, setDeleteSuccess] = useState(null);

    // 오늘 날짜 구하기 (과거/미래 구분용)
    const getTodayStr = () => {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    };

    // entries 데이터를 groupId 기준으로 예쁘게 그룹화하기
    const groupedInstallments = useMemo(() => {
        const groups = {};
        const todayStr = getTodayStr();

        // 날짜순으로 정렬
        const sortedEntries = [...entries].sort((a, b) => new Date(a.date) - new Date(b.date));

        sortedEntries.forEach(entry => {
            if (entry.groupId) {
                if (!groups[entry.groupId]) {
                    groups[entry.groupId] = {
                        groupId: entry.groupId,
                        title: entry.customItems?.[0]?.name || '알 수 없는 지출',
                        amount: entry.customItems?.[0]?.amount || 0,
                        entries: [],
                        totalCount: 0,
                        paidCount: 0,
                        startDate: entry.date,
                        endDate: entry.date,
                        isCompleted: false,
                    };
                }
                
                groups[entry.groupId].entries.push(entry);
                groups[entry.groupId].totalCount++;
                groups[entry.groupId].endDate = entry.date;
                
                // 오늘 날짜보다 작거나 같으면 '결제 완료(진행됨)'로 간주
                if (entry.date <= todayStr) {
                    groups[entry.groupId].paidCount++;
                }
            }
        });

        // 완료 여부 체크 및 최신순 정렬
        return Object.values(groups).map(group => ({
            ...group,
            isCompleted: group.paidCount === group.totalCount
        })).sort((a, b) => new Date(b.startDate) - new Date(a.startDate));
    }, [entries]);

    // ✨ 현재 선택된 탭에 맞춰서 보여줄 데이터만 필터링하기
    const filteredInstallments = useMemo(() => {
        return groupedInstallments.filter(group => {
            if (activeTab === 'progress') return !group.isCompleted; // 진행 중 탭
            if (activeTab === 'completed') return group.isCompleted;   // 완료됨 탭
            return true;
        });
    }, [groupedInstallments, activeTab]);

    // 삭제 실행 함수
    const handleDelete = async (mode) => {
        if (!deleteModal?.group || isDeletingEntries) return;

        const todayStr = getTodayStr();
        let entriesToDelete = [];

        if (mode === 'all') {
            entriesToDelete = deleteModal.group.entries;
        } else if (mode === 'future') {
            entriesToDelete = deleteModal.group.entries.filter(e => e.date > todayStr);
        } else if (mode === 'selected') {
            const selectedIds = new Set(selectedEntryIds);
            entriesToDelete = deleteModal.group.entries.filter(entry => selectedIds.has(String(entry.id)));
        }

        if (entriesToDelete.length === 0) {
            alert(mode === 'selected' ? '삭제할 회차를 선택해주세요.' : '삭제할 내역이 없습니다.');
            return;
        }

        setIsDeletingEntries(true);
        try {
            const result = await onDeleteEntries(entriesToDelete);
            if (result?.success === false) return;
            setSelectedEntryIds([]);
            setDeleteModal(null);
            setDeleteSuccess({
                count: result?.deletedCount ?? entriesToDelete.length,
                groupTitle: deleteModal.group.title
            });
        } catch (error) {
            alert(error?.message || '일정 삭제에 실패했습니다. 다시 시도해주세요.');
        } finally {
            setIsDeletingEntries(false);
        }
    };

    return (
        <div className={`fixed inset-0 z-50 flex flex-col ${isDarkMode ? 'bg-gray-900 text-gray-100' : 'bg-gray-50 text-gray-800'}`}>
            
            {/* 상단 헤더 */}
            <div className={`relative flex items-end justify-between px-4 pb-3 pt-10 z-10 ${isDarkMode ? 'bg-gray-800' : 'bg-white'}`}>
                <button onClick={onBack} className="absolute left-2 bottom-1.5 p-2 rounded-full hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors">
                    <ChevronLeft size={26} />
                </button>
                <h2 className="w-full text-[19px] sm:text-xl font-extrabold text-center mb-0.5">할부 / 정기결제 관리</h2>
            </div>

            {/* ✨ 진행 중 / 완료됨 탭 메뉴 */}
            <div className={`flex px-4 pt-1 shadow-sm z-10 ${isDarkMode ? 'bg-gray-800 border-b border-gray-700' : 'bg-white border-b border-gray-200'}`}>
                <button
                    onClick={() => setActiveTab('progress')}
                    className={`flex-1 pb-3 pt-2 text-center font-extrabold text-[15px] transition-all border-b-[3px] ${
                        activeTab === 'progress'
                            ? 'border-blue-500 text-blue-500'
                            : 'border-transparent text-gray-400 hover:text-gray-500'
                    }`}
                >
                    진행 중 <span className={`ml-1 px-2 py-0.5 rounded-full text-xs ${activeTab === 'progress' ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400' : 'bg-gray-100 dark:bg-gray-700 text-gray-400'}`}>
                        {groupedInstallments.filter(g => !g.isCompleted).length}
                    </span>
                </button>
                <button
                    onClick={() => setActiveTab('completed')}
                    className={`flex-1 pb-3 pt-2 text-center font-extrabold text-[15px] transition-all border-b-[3px] ${
                        activeTab === 'completed'
                            ? 'border-green-500 text-green-500'
                            : 'border-transparent text-gray-400 hover:text-gray-500'
                    }`}
                >
                    완료됨 <span className={`ml-1 px-2 py-0.5 rounded-full text-xs ${activeTab === 'completed' ? 'bg-green-100 dark:bg-green-900/40 text-green-600 dark:text-green-400' : 'bg-gray-100 dark:bg-gray-700 text-gray-400'}`}>
                        {groupedInstallments.filter(g => g.isCompleted).length}
                    </span>
                </button>
            </div>

            {/* 메인 리스트 영역 */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {filteredInstallments.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full opacity-50 space-y-3 pt-20">
                        <Calendar size={48} className={isDarkMode ? 'text-gray-600' : 'text-gray-400'} />
                        <p className="text-lg font-bold">
                            {activeTab === 'progress' ? '진행 중인 결제 내역이 없습니다.' : '완료된 결제 내역이 없습니다.'}
                        </p>
                    </div>
                ) : (
                    filteredInstallments.map((group) => (
                        <div key={group.groupId} className={`p-4 rounded-2xl shadow-sm border ${isDarkMode ? 'bg-gray-800 border-gray-700' : 'bg-white border-gray-200'} transition-all`}>
                            
                            <div className="flex justify-between items-start mb-3">
                                <div className="flex items-center gap-2">
                                    <div className={`p-2 rounded-xl ${group.isCompleted ? (isDarkMode ? 'bg-green-900/40 text-green-400' : 'bg-green-100 text-green-600') : (isDarkMode ? 'bg-blue-900/40 text-blue-400' : 'bg-blue-100 text-blue-600')}`}>
                                        <CreditCard size={20} />
                                    </div>
                                    <div>
                                        <h3 className={`font-bold text-lg leading-tight ${group.isCompleted ? (isDarkMode ? 'text-gray-400' : 'text-gray-500') : ''}`}>
                                            {group.title}
                                        </h3>
                                        <p className={`text-xs font-semibold ${isDarkMode ? 'text-gray-400' : 'text-gray-500'}`}>
                                            1회 {group.amount.toLocaleString()}원
                                        </p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSelectedEntryIds([]);
                                        setDeleteModal({ isOpen: true, group, mode: 'actions' });
                                    }}
                                    aria-label={`${group.title} 관리`}
                                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold transition-colors border ${isDarkMode ? 'border-gray-600 bg-gray-700/70 text-gray-200 hover:bg-gray-700' : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100'}`}
                                >
                                    <ListChecks size={17} strokeWidth={2.2} />
                                    <span>관리</span>
                                </button>
                            </div>

                            <div className={`p-3 rounded-xl mb-3 space-y-1.5 ${isDarkMode ? 'bg-gray-900/50' : 'bg-gray-50'}`}>
                                <div className="flex justify-between text-sm">
                                    <span className="text-gray-500 dark:text-gray-400 font-medium">진행 기간</span>
                                    <span className="font-bold">{group.startDate} ~ {group.endDate}</span>
                                </div>
                                <div className="flex justify-between text-sm">
                                    <span className="text-gray-500 dark:text-gray-400 font-medium">진행 상황</span>
                                    <span className="font-bold">
                                        <span className={group.isCompleted ? 'text-green-500' : 'text-blue-500'}>{group.paidCount}회</span> / {group.totalCount}회
                                    </span>
                                </div>
                            </div>

                            {/* 프로그레스 바 (진행률) */}
                            <div className="w-full h-2.5 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                                <div 
                                    className={`h-full rounded-full transition-all duration-500 ${group.isCompleted ? 'bg-green-500' : 'bg-blue-500'}`} 
                                    style={{ width: `${(group.paidCount / group.totalCount) * 100}%` }}
                                ></div>
                            </div>
                        </div>
                    ))
                )}
                <div className="h-4"></div>
            </div>

            {/* 스마트 삭제 팝업 모달 */}
            {deleteModal?.isOpen && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-5 animate-in fade-in duration-200" onClick={() => setDeleteModal(null)}>
                    <div className={`w-full max-w-sm max-h-[85vh] overflow-hidden rounded-3xl shadow-2xl animate-in zoom-in-95 duration-200 ${isDarkMode ? 'bg-gray-800 border border-gray-700' : 'bg-white'}`} onClick={e => e.stopPropagation()}>
                        {deleteModal.mode === 'select' ? (
                            <div className="flex max-h-[85vh] flex-col p-5">
                                <div className="text-center space-y-1 mb-3">
                                    <h3 className="text-lg font-extrabold">회차 선택 삭제</h3>
                                    <p className={`text-sm ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>
                                        [{deleteModal.group.title}]에서 삭제할 회차만 선택하세요.
                                    </p>
                                </div>

                                <div className="flex items-center justify-between mb-2">
                                    <span className="text-xs font-semibold text-gray-500">
                                        {selectedEntryIds.length}회차 선택됨 / 총 {deleteModal.group.entries.length}회차
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const allIds = deleteModal.group.entries.map(entry => String(entry.id));
                                            const allSelected = allIds.every(id => selectedEntryIds.includes(id));
                                            setSelectedEntryIds(allSelected ? [] : allIds);
                                        }}
                                        className="text-sm font-bold text-blue-500"
                                    >
                                        {deleteModal.group.entries.every(entry => selectedEntryIds.includes(String(entry.id))) ? '전체 해제' : '전체 선택'}
                                    </button>
                                </div>

                                <div className="flex-1 overflow-y-auto rounded-xl border divide-y dark:divide-gray-700 dark:border-gray-700">
                                    {[...deleteModal.group.entries]
                                        .sort((a, b) => new Date(a.date) - new Date(b.date))
                                        .map((entry, index) => {
                                            const entryId = String(entry.id);
                                            const isChecked = selectedEntryIds.includes(entryId);
                                            const amount = Number(entry.customItems?.[0]?.amount) || 0;
                                            const occurrence = String(entry.memo || '').match(/\((\d+)\/(\d+)회차\)$/);
                                            const occurrenceLabel = occurrence
                                                ? `${occurrence[1]}회차 (전체 ${occurrence[2]}회)`
                                                : `${index + 1}회차`;
                                            return (
                                                <label
                                                    key={entryId}
                                                    className={`flex items-center gap-3 px-3 py-3 cursor-pointer ${isChecked ? (isDarkMode ? 'bg-red-900/20' : 'bg-red-50') : ''}`}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={isChecked}
                                                        onChange={() => setSelectedEntryIds(prev =>
                                                            prev.includes(entryId)
                                                                ? prev.filter(id => id !== entryId)
                                                                : [...prev, entryId]
                                                        )}
                                                        className="h-5 w-5 accent-red-500"
                                                    />
                                                    <span className="flex-1 text-left">
                                                        <span className="block text-sm font-bold">{occurrenceLabel}</span>
                                                        <span className="block text-xs text-gray-500">{entry.date}</span>
                                                    </span>
                                                    <span className="text-sm font-bold tabular-nums">{amount.toLocaleString()}원</span>
                                                </label>
                                            );
                                        })}
                                </div>

                                <div className="flex gap-2 mt-4">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedEntryIds([]);
                                            setDeleteModal({ ...deleteModal, mode: 'actions' });
                                        }}
                                        disabled={isDeletingEntries}
                                        className={`flex-1 py-3 rounded-xl font-bold ${isDarkMode ? 'bg-gray-700 text-gray-200' : 'bg-gray-100 text-gray-600'}`}
                                    >
                                        뒤로
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleDelete('selected')}
                                        disabled={isDeletingEntries || selectedEntryIds.length === 0}
                                        className="flex-1 py-3 rounded-xl bg-red-600 text-white font-bold disabled:opacity-50"
                                    >
                                        {isDeletingEntries ? '삭제 중...' : `선택한 ${selectedEntryIds.length}건 삭제`}
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div className="flex flex-col items-center text-center space-y-4 p-6">
                                <div className="w-16 h-16 rounded-full flex items-center justify-center mb-1 bg-red-100 dark:bg-red-900/30 text-red-500">
                                    <AlertCircle size={32} />
                                </div>
                                <h3 className="text-xl font-extrabold tracking-tight">일정 삭제</h3>
                                <p className={`text-[15px] leading-relaxed ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>
                                    <span className="font-bold text-blue-500">[{deleteModal.group.title}]</span> 내역을 삭제합니다.<br/>어떤 방식으로 삭제할까요?
                                </p>

                                <div className="flex flex-col gap-2 w-full mt-4">
                                    <button
                                        onClick={() => setDeleteModal({ ...deleteModal, mode: 'select' })}
                                        className={`w-full py-3.5 px-4 rounded-xl font-bold text-left flex justify-between items-center transition-colors border-2 ${isDarkMode ? 'border-red-900/50 hover:bg-gray-700 bg-gray-700/50' : 'border-red-100 hover:bg-red-50 bg-white'}`}
                                    >
                                        <span className="text-red-500">회차 선택 삭제</span>
                                        <ChevronRight size={18} className="opacity-50" />
                                    </button>
                                    <button
                                        onClick={() => handleDelete('future')}
                                        disabled={isDeletingEntries}
                                        className={`w-full py-3.5 px-4 rounded-xl font-bold text-left flex justify-between items-center transition-colors border-2 ${isDarkMode ? 'border-blue-900/50 hover:bg-gray-700 bg-gray-700/50' : 'border-blue-100 hover:bg-blue-50 bg-white'}`}
                                    >
                                        <span className={isDarkMode ? 'text-blue-400' : 'text-blue-600'}>앞으로 남은 일정만 삭제</span>
                                        <ChevronRight size={18} className="opacity-50" />
                                    </button>
                                    <button
                                        onClick={() => handleDelete('all')}
                                        disabled={isDeletingEntries}
                                        className={`w-full py-3.5 px-4 rounded-xl font-bold text-left flex justify-between items-center transition-colors border-2 ${isDarkMode ? 'border-red-900/50 hover:bg-gray-700 bg-gray-700/50' : 'border-red-100 hover:bg-red-50 bg-white'}`}
                                    >
                                        <span className="text-red-500">과거 내역 포함 전체 삭제</span>
                                        <ChevronRight size={18} className="opacity-50" />
                                    </button>
                                </div>

                                <button
                                    onClick={() => {
                                        setSelectedEntryIds([]);
                                        setDeleteModal(null);
                                    }}
                                    className={`w-full py-3 mt-2 rounded-xl font-bold transition-colors ${isDarkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                                >
                                    취소
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* 삭제 완료 안내 팝업 */}
            {deleteSuccess && (
                <div
                    className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 backdrop-blur-sm p-5 animate-in fade-in duration-200"
                    onClick={() => setDeleteSuccess(null)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="installment-delete-success-title"
                        className={`w-full max-w-xs rounded-3xl p-6 shadow-2xl animate-in zoom-in-95 duration-200 ${isDarkMode ? 'bg-gray-800 border border-gray-700 text-gray-100' : 'bg-white text-gray-900'}`}
                        onClick={event => event.stopPropagation()}
                    >
                        <div className="flex flex-col items-center text-center">
                            <div className={`w-[68px] h-[68px] rounded-full flex items-center justify-center mb-4 ${isDarkMode ? 'bg-emerald-900/30 text-emerald-400' : 'bg-emerald-50 text-emerald-600'}`}>
                                <CheckCircle2 size={38} strokeWidth={2.2} />
                            </div>
                            <h3 id="installment-delete-success-title" className="text-xl font-extrabold tracking-tight">
                                삭제 완료
                            </h3>
                            <p className={`mt-2 text-sm leading-relaxed ${isDarkMode ? 'text-gray-300' : 'text-gray-600'}`}>
                                <span className="font-bold">{deleteSuccess.groupTitle}</span>
                                <br />
                                <span className="font-extrabold text-emerald-600 dark:text-emerald-400">{deleteSuccess.count}건</span>의 일정이 삭제되었습니다.
                            </p>
                            <button
                                type="button"
                                onClick={() => setDeleteSuccess(null)}
                                autoFocus
                                className="w-full mt-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-sm transition-colors"
                            >
                                확인
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default InstallmentManagePage;