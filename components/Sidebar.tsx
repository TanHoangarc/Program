
import React, { useState, useRef, useEffect } from 'react';
import { LayoutDashboard, FileInput, Ship, Container, Building2, UserCircle, Briefcase, FileUp, FileText, CreditCard, ShoppingCart, Database, RotateCcw, ChevronRight, Settings, BadgeDollarSign, LogOut, Send, Search, Landmark, FileCheck, ChevronDown, X, Coins, Cpu, IdCard, Sparkles, Zap, TrendingUp, Key, WalletCards } from 'lucide-react';
import { getUserAvatar } from '../utils/userAvatar';
import { BRAND_LOGO_SRC } from '../constants';

interface SidebarProps {
  currentPage: 'entry' | 'reports' | 'debt' | 'booking' | 'demurrage' | 'amis-thu' | 'amis-chi' | 'amis-ban' | 'amis-mua' | 'data-lines' | 'data-customers' | 'system' | 'lookup' | 'payment' | 'cvhc' | 'debit-note' | 'salary' | 'investment' | 'settlement' | 'tasks' | 'disbursement' | 'tool-ai' | 'nfc' | 'bank-tcb' | 'bank-mb' | 'yearly-profit' | 'api-keys';
  onNavigate: (page: any) => void;
  currentUser: { username: string, role: string } | null;
  onLogout: () => void;
  onSendPending: () => void;
  isOpen: boolean;
  onClose: () => void;
}

// --- STABLE COMPONENTS (DEFINED OUTSIDE SIDEBAR) ---
const MenuItem = ({ 
  active, 
  onClick, 
  icon: Icon, 
  label, 
  statusColor,
  hasSubmenu = false,
  isOpen = false
}: { 
  active: boolean; 
  onClick: (e: React.MouseEvent) => void; 
  icon: any; 
  label: string; 
  statusColor?: string; 
  hasSubmenu?: boolean;
  isOpen?: boolean;
}) => (
  <button
    onClick={onClick}
    className={`w-full flex items-center justify-between px-4 py-2.5 mb-1 rounded-xl transition-all duration-200 group border outline-none ${
      active || isOpen
        ? 'bg-white/10 text-white shadow-sm border-white/5'
        : 'border-transparent text-slate-300 hover:bg-white/5 hover:text-white'
    }`}
  >
    <div className="flex items-center space-x-3">
      {statusColor ? (
         <div className={`w-2 h-2 rounded-full ${statusColor} shadow-[0_0_8px_rgba(255,255,255,0.5)]`}></div>
      ) : (
         <Icon className={`w-5 h-5 ${active || isOpen ? 'text-teal-300' : 'text-slate-400 group-hover:text-teal-200'}`} />
      )}
      <span className={`text-sm ${active || isOpen ? 'font-semibold tracking-wide' : 'font-medium'}`}>{label}</span>
    </div>
    {hasSubmenu ? (
      <ChevronRight className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${isOpen ? 'text-white rotate-90' : ''}`} />
    ) : (
      active && <div className="w-1.5 h-1.5 rounded-full bg-teal-400 shadow-[0_0_8px_#2dd4bf]"></div>
    )}
  </button>
);

const SubMenuItem = ({ active, onClick, icon: Icon, label }: { active: boolean, onClick: (e: React.MouseEvent) => void, icon: any, label: string }) => (
    <button
      onClick={onClick}
      className={`w-full flex items-center space-x-3 px-3 py-2.5 rounded-lg text-sm transition-colors mb-1 outline-none ${
          active ? 'text-teal-300 bg-white/10 font-medium' : 'text-slate-300 hover:text-white hover:bg-white/5'
      }`}
    >
        <Icon className={`w-4 h-4 ${active ? 'text-teal-300' : 'text-slate-500'}`} />
        <span>{label}</span>
    </button>
);

export const Sidebar: React.FC<SidebarProps> = ({ 
  currentPage, onNavigate, currentUser, onLogout, onSendPending,
  isOpen, onClose 
}) => {
  
  const role = currentUser?.role || 'Guest';
  const isAdmin = role === 'Admin';
  const isDocs = role === 'Docs';
  const isCus = role === 'Cus';
  const isCusPaymentAllowed = (currentUser?.username || '').trim().toLowerCase() === 'cushcmlh';

  // Permission Logic:
  // Admin: full access
  // Docs: Payment and Lookup
  // Cus (CSKH): Tra cứu (lookup), Debit note (debit-note), Tool AI (tool-ai) (+ Thanh toán for CushcmLH)
  const canViewOverview = isAdmin; 
  const canViewOperations = isAdmin; 
  const canViewDataPayment = isAdmin || isDocs || isCus; 
  const canViewAccounting = isAdmin; 
  const canViewData = isAdmin; 
  const canViewSystem = isAdmin; 
  const canViewToolAI = isAdmin || isCus; 
  const canViewNfc = isAdmin; 
  const canViewApiKeys = isAdmin; 
  
  const canSendPending = false;

  // State for Flyout Menu
  const [activeGroup, setActiveGroup] = useState<string | null>(null);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  
  const sidebarRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const floatingMenuRef = useRef<HTMLDivElement>(null);
  
  // Timer ref for auto-close delay
  const closeTimerRef = useRef<any>(null);
  // Ref to prevent immediate closing on scroll momentum
  const lastOpenTimeRef = useRef<number>(0);

  // Close menu on scroll to prevent misalignment
  useEffect(() => {
      const handleScroll = () => {
          // Only close if enough time has passed since opening (300ms)
          // This prevents residual scroll momentum from closing the menu immediately after clicking
          if (activeGroup && Date.now() - lastOpenTimeRef.current > 300) {
              setActiveGroup(null);
          }
      };
      const navEl = navRef.current;
      if (navEl) navEl.addEventListener('scroll', handleScroll, { passive: true });
      return () => navEl?.removeEventListener('scroll', handleScroll);
  }, [activeGroup]);

  // Close menus when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (activeGroup) {
          const target = event.target as Node;
          // If click is inside sidebar or floating menu, let the specific handlers deal with it
          if (sidebarRef.current?.contains(target) || floatingMenuRef.current?.contains(target)) {
              return;
          }
          setActiveGroup(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [activeGroup]);

  // --- MOUSE HANDLERS FOR AUTO-CLOSE ---
  const handleMouseEnter = () => {
      if (closeTimerRef.current) {
          clearTimeout(closeTimerRef.current);
          closeTimerRef.current = null;
      }
  };

  const handleMouseLeave = () => {
      closeTimerRef.current = setTimeout(() => {
          setActiveGroup(null);
      }, 300);
  };

  const handleGroupClick = (e: React.MouseEvent, group: string) => {
    e.preventDefault();
    e.stopPropagation();

    if (activeGroup === group) {
        setActiveGroup(null);
        return;
    }

    lastOpenTimeRef.current = Date.now();

    const rect = e.currentTarget.getBoundingClientRect();
    setMenuStyle({
        top: rect.top,
        left: rect.right + 12, // 12px margin
        position: 'fixed'
    });
    setActiveGroup(group);
  };

  const handleNavigate = (e: React.MouseEvent, page: any) => {
    e.preventDefault();
    e.stopPropagation();
    
    onNavigate(page);
    setActiveGroup(null);
    if (window.innerWidth < 768) {
      onClose();
    }
  };

  // --- FLOATING MENU RENDERER ---
  const renderFloatingMenu = () => {
      if (!activeGroup) return null;

      let content = null;

      switch (activeGroup) {
          case 'amis':
              content = (
                  <>
                      <SubMenuItem active={currentPage === 'amis-thu'} onClick={(e) => handleNavigate(e, 'amis-thu')} icon={FileText} label="Phiếu Thu" />
                      <SubMenuItem active={currentPage === 'amis-chi'} onClick={(e) => handleNavigate(e, 'amis-chi')} icon={CreditCard} label="Phiếu Chi" />
                      <SubMenuItem active={currentPage === 'amis-ban'} onClick={(e) => handleNavigate(e, 'amis-ban')} icon={ShoppingCart} label="Phiếu Bán Hàng" />
                      <SubMenuItem active={currentPage === 'amis-mua'} onClick={(e) => handleNavigate(e, 'amis-mua')} icon={Briefcase} label="Phiếu Mua Hàng" />
                  </>
              );
              break;
          case 'bank':
              content = (
                  <>
                      <SubMenuItem active={currentPage === 'bank-tcb'} onClick={(e) => handleNavigate(e, 'bank-tcb')} icon={Briefcase} label="Techcom Bank" />
                      <SubMenuItem active={currentPage === 'bank-mb'} onClick={(e) => handleNavigate(e, 'bank-mb')} icon={Coins} label="MB Bank" />
                  </>
              );
              break;
          case 'data':
              content = (
                  <>
                      <SubMenuItem active={currentPage === 'data-lines'} onClick={(e) => handleNavigate(e, 'data-lines')} icon={Ship} label="Hãng Tàu" />
                      <SubMenuItem active={currentPage === 'data-customers'} onClick={(e) => handleNavigate(e, 'data-customers')} icon={UserCircle} label="Khách Hàng" />
                  </>
              );
              break;
      }

      if (!content) return null;

      return (
          <div 
            ref={floatingMenuRef}
            className="fixed z-[60] w-56 bg-slate-800 rounded-xl shadow-2xl border border-white/10 p-2 animate-in fade-in slide-in-from-left-2 duration-200"
            style={menuStyle}
            onMouseDown={(e) => e.stopPropagation()}
            onMouseEnter={handleMouseEnter} // Keep open when hovering the menu itself
            onMouseLeave={handleMouseLeave} // Close when leaving the menu
          >
             {content}
          </div>
      );
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div 
          className="fixed inset-0 bg-black/50 backdrop-blur-sm z-40 md:hidden"
          onClick={onClose}
        />
      )}

      {/* Sidebar Container */}
      <div 
        ref={sidebarRef}
        // Attach Mouse Handlers to the Sidebar Container
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className={`
        fixed z-50 flex flex-col bg-slate-900 shadow-2xl border-r border-white/10 md:border md:border-white/10 transition-transform duration-300 ease-in-out
        w-64 h-full top-0 left-0 
        md:h-[96vh] md:top-[2vh] md:left-4 md:rounded-3xl
        ${isOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
      `}>
        {/* Dark Gradient Background */}
        <div className="absolute inset-0 bg-gradient-to-b from-slate-900 via-slate-800 to-teal-900 z-0 md:rounded-3xl overflow-hidden pointer-events-none"></div>
        
        {/* Header */}
        <div className="relative z-10 px-6 py-6 border-b border-white/5 flex justify-between items-center shrink-0">
           <div className="flex items-center space-x-3 text-white">
              <div className="w-11 h-11 rounded-full bg-white/10 p-0.5 border border-white/20 shadow-lg shrink-0 flex items-center justify-center overflow-hidden">
                 <img
                   src={BRAND_LOGO_SRC}
                   alt="Kimberry Logo"
                   className="w-full h-full object-contain rounded-full"
                 />
              </div>
              <div>
                 <h1 className="font-bold text-lg leading-tight tracking-tight">KIMBERRY</h1>
                 <p className="text-[10px] text-teal-200 uppercase tracking-widest opacity-80">Merchant Line</p>
              </div>
           </div>
           {/* Mobile Close Button */}
           <button onClick={onClose} className="md:hidden text-slate-400 hover:text-white">
             <X className="w-6 h-6" />
           </button>
        </div>

        {/* Menu - SCROLLABLE AREA */}
        <nav 
            ref={navRef}
            className="relative z-10 flex-1 px-4 space-y-1 pt-4 pb-2 overflow-y-auto overflow-x-hidden scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent custom-scrollbar"
        >
          
          {/* OVERVIEW SECTION */}
          {canViewOverview && (
            <>
              <MenuItem active={currentPage === 'reports'} onClick={(e) => handleNavigate(e, 'reports')} icon={LayoutDashboard} label="Dashboard" />
              <MenuItem active={currentPage === 'debt'} onClick={(e) => handleNavigate(e, 'debt')} icon={WalletCards} label="Công Nợ" />
            </>
          )}

          {/* OPERATIONS SECTION */}
          {canViewOperations && (
            <>
              <MenuItem active={currentPage === 'entry'} onClick={(e) => handleNavigate(e, 'entry')} icon={FileInput} label="Nhập Job" statusColor="bg-teal-400" />
              <MenuItem active={currentPage === 'booking'} onClick={(e) => handleNavigate(e, 'booking')} icon={Container} label="Booking" statusColor="bg-blue-400" />
              <MenuItem active={currentPage === 'demurrage'} onClick={(e) => handleNavigate(e, 'demurrage')} icon={Database} label="Demurrage" statusColor="bg-orange-400" />
            </>
          )}

          {/* DATA AND PAYMENT SECTION */}
          {canViewDataPayment && (
            <>
              {(isAdmin || isDocs || isCus) && (
                <MenuItem active={currentPage === 'lookup'} onClick={(e) => handleNavigate(e, 'lookup')} icon={Search} label="Tra cứu" />
              )}
              {(isAdmin || isDocs || isCusPaymentAllowed) && (
                <MenuItem active={currentPage === 'payment'} onClick={(e) => handleNavigate(e, 'payment')} icon={Landmark} label="Thanh Toán" />
              )}
              {isAdmin && (
                <MenuItem active={currentPage === 'cvhc'} onClick={(e) => handleNavigate(e, 'cvhc')} icon={FileCheck} label="Nộp CVHC" />
              )}
              {(isAdmin || isCus) && (
                <MenuItem active={currentPage === 'debit-note'} onClick={(e) => handleNavigate(e, 'debit-note')} icon={FileText} label="Debit Note" />
              )}
            </>
          )}

          {/* ACCOUNTING SECTION */}
          {canViewAccounting && (
            <>
              <MenuItem 
                  active={['amis-thu', 'amis-chi', 'amis-ban', 'amis-mua'].includes(currentPage)}
                  onClick={(e) => handleGroupClick(e, 'amis')}
                  icon={FileUp}
                  label="Kế Toán AMIS"
                  hasSubmenu={true}
                  isOpen={activeGroup === 'amis'}
              />
              <MenuItem 
                  active={['bank-tcb', 'bank-mb'].includes(currentPage)}
                  onClick={(e) => handleGroupClick(e, 'bank')}
                  icon={Landmark}
                  label="Ngân hàng"
                  hasSubmenu={true}
                  isOpen={activeGroup === 'bank'}
              />
            </>
          )}

          {canViewData && (
            <MenuItem 
                active={['data-lines', 'data-customers'].includes(currentPage)}
                onClick={(e) => handleGroupClick(e, 'data')}
                icon={Database}
                label="Danh Mục"
                hasSubmenu={true}
                isOpen={activeGroup === 'data'}
            />
          )}

          {canViewToolAI && (
            <MenuItem active={currentPage === 'tool-ai'} onClick={(e) => handleNavigate(e, 'tool-ai')} icon={Cpu} label="Tool AI" />
          )}

          {canViewApiKeys && (
            <MenuItem active={currentPage === 'api-keys'} onClick={(e) => handleNavigate(e, 'api-keys')} icon={Key} label="Key API" />
          )}

          {canViewNfc && (
            <MenuItem active={currentPage === 'nfc'} onClick={(e) => handleNavigate(e, 'nfc')} icon={IdCard} label="NFC Cards" />
          )}

          {canViewSystem && (
            <MenuItem active={currentPage === 'system'} onClick={(e) => handleNavigate(e, 'system')} icon={Settings} label="Hệ Thống" />
          )}
        </nav>

        {/* Footer */}
        <div className="relative z-10 p-4 mt-auto border-t border-white/5 bg-black/20 space-y-3 shrink-0">
          {canSendPending && (
            <button
              onClick={(e) => { e.preventDefault(); onSendPending(); }}
              className="w-full bg-amber-500 hover:bg-amber-400 text-slate-900 font-bold py-2.5 px-3 rounded-xl transition-all shadow-lg hover:shadow-amber-500/20 flex items-center justify-center space-x-2 group"
            >
              <Send className="w-4 h-4 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 transition-transform" />
              <span className="text-xs uppercase tracking-wide">Gửi Dữ Liệu Duyệt</span>
            </button>
          )}

          {currentUser && (
            <div className="flex items-center justify-between px-1">
               <div className="flex items-center space-x-3">
                  <div className="relative w-9 h-9 rounded-full ring-2 ring-teal-500/40 shadow-lg overflow-hidden shrink-0 bg-slate-800">
                     <img
                       src={getUserAvatar({ username: currentUser.username, role: currentUser.role as any, pass: '' })}
                       alt={currentUser.username}
                       className="w-full h-full object-cover"
                       onError={(e) => {
                         (e.target as HTMLElement).style.display = 'none';
                       }}
                     />
                     <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-500 border-2 border-slate-900 rounded-full"></span>
                  </div>
                  <div className="overflow-hidden">
                     <p className="text-xs font-bold text-slate-200 truncate max-w-[100px]">{currentUser.username}</p>
                     <div className="flex items-center gap-1">
                       <p className="text-[10px] text-teal-400 font-medium">{currentUser.role === 'Cus' ? 'CSKH' : currentUser.role}</p>
                       <span className="w-1 h-1 rounded-full bg-emerald-500"></span>
                       <span className="text-[9px] text-emerald-400">Online</span>
                     </div>
                  </div>
               </div>
               <button onClick={(e) => { e.preventDefault(); onLogout(); }} className="p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-all" title="Đăng xuất">
                  <LogOut className="w-4 h-4" />
               </button>
            </div>
          )}
        </div>
      </div>

      {/* Render Floating Menu Outside the Sidebar structure to avoid clipping */}
      {renderFloatingMenu()}
    </>
  );
};
