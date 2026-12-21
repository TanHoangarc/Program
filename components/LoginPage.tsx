
import React, { useState } from 'react';
import { Lock, User, Eye, EyeOff, AlertCircle, ArrowRight, ShieldCheck } from 'lucide-react';
import { BRAND_LOGO_SRC } from '../utils/brandLogo';

interface LoginPageProps {
  onLogin: (username: string, pass: string, remember: boolean) => void;
  error?: string;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin, error }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [rememberMe, setRememberMe] = useState(false); // State cho ghi nhớ
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !password) return;
    
    setIsLoading(true);
    // Simulate network delay for "High Security" feel
    setTimeout(() => {
        onLogin(username, password, rememberMe);
        setIsLoading(false);
    }, 800);
  };

  return (
    <div className="min-h-[100dvh] w-full flex items-center justify-center p-4 py-6 relative overflow-y-auto overflow-x-hidden">
      {/* Background is handled by index.html's .mesh-bg, we just need to be transparent */}
      
      <div className="glass-panel w-full max-w-md rounded-3xl shadow-2xl overflow-hidden z-10 border border-white/40 my-auto">
        
        {/* Header */}
        <div className="bg-gradient-to-br from-blue-900/90 to-slate-900/90 p-6 sm:p-10 text-center relative backdrop-blur-md">
           <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-10"></div>
           <div className="relative z-10">
             <div className="mx-auto w-20 h-20 sm:w-24 sm:h-24 bg-white/15 rounded-full p-1 flex items-center justify-center backdrop-blur-md mb-4 sm:mb-5 border border-white/25 shadow-[0_0_24px_rgba(56,189,248,0.35)] overflow-hidden">
                <img
                  src={BRAND_LOGO_SRC}
                  alt="Kimberry Logo"
                  className="w-full h-full object-contain rounded-full"
                />
             </div>
             <h1 className="text-xl sm:text-2xl font-black text-white tracking-widest uppercase drop-shadow-md">Kimberry</h1>
             <p className="text-teal-200 text-[11px] sm:text-xs mt-1 uppercase tracking-[0.25em] sm:tracking-[0.3em] font-semibold flex items-center justify-center gap-2">
               Merchant Line
             </p>
           </div>
        </div>

        {/* Form */}
        <div className="p-5 sm:p-8 sm:pt-10 bg-white/60 sm:bg-white/40 backdrop-blur-xl">
           <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-6">
              
              <div className="space-y-1.5 sm:space-y-2">
                 <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider ml-1">Tài khoản</label>
                 <div className="relative group">
                    <div className="absolute left-0 top-0 h-full w-12 flex items-center justify-center text-slate-500 group-focus-within:text-blue-600 transition-colors">
                       <User className="w-5 h-5" />
                    </div>
                    <input 
                      type="text" 
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      className="glass-input w-full pl-12 pr-4 py-3.5 rounded-xl text-base sm:text-sm focus:ring-2 focus:ring-blue-500/50 transition-all font-semibold text-slate-800 placeholder-slate-400/70"
                      placeholder="Nhập tên đăng nhập..."
                    />
                 </div>
              </div>

              <div className="space-y-1.5 sm:space-y-2">
                 <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider ml-1">Mật khẩu</label>
                 <div className="relative group">
                    <div className="absolute left-0 top-0 h-full w-12 flex items-center justify-center text-slate-500 group-focus-within:text-blue-600 transition-colors">
                       <Lock className="w-5 h-5" />
                    </div>
                    <input 
                      type={showPass ? "text" : "password"} 
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="current-password"
                      className="glass-input w-full pl-12 pr-12 py-3.5 rounded-xl text-base sm:text-sm focus:ring-2 focus:ring-blue-500/50 transition-all font-semibold text-slate-800 placeholder-slate-400/70"
                      placeholder="Nhập mật khẩu..."
                    />
                    <button 
                      type="button"
                      onClick={() => setShowPass(!showPass)}
                      className="absolute right-0 top-0 h-full w-12 flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer transition-colors"
                      aria-label={showPass ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                    >
                       {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                 </div>
              </div>

              {/* Remember Me Checkbox */}
              <div className="flex items-center ml-1">
                <label className="flex items-center space-x-2 cursor-pointer group min-h-[40px]">
                  <div className="relative">
                    <input 
                      type="checkbox" 
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="sr-only"
                    />
                    <div className={`w-5 h-5 border-2 rounded-md transition-all flex items-center justify-center ${rememberMe ? 'bg-blue-600 border-blue-600' : 'bg-white/50 border-slate-400 group-hover:border-blue-500'}`}>
                      {rememberMe && <svg className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7"></path></svg>}
                    </div>
                  </div>
                  <span className={`text-xs font-semibold transition-colors ${rememberMe ? 'text-blue-700' : 'text-slate-600 group-hover:text-blue-600'}`}>
                    Ghi nhớ đăng nhập
                  </span>
                </label>
              </div>

              {error && (
                <div className="bg-red-50/80 backdrop-blur-sm border border-red-100 text-red-600 text-sm p-3.5 sm:p-4 rounded-xl flex items-start gap-3 shadow-sm">
                   <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                   <span className="font-medium leading-tight">{error}</span>
                </div>
              )}

              <button 
                type="submit" 
                disabled={isLoading}
                className="w-full bg-gradient-to-r from-blue-900 to-slate-900 hover:from-blue-800 hover:to-slate-800 text-white font-bold py-3.5 sm:py-4 rounded-xl shadow-lg hover:shadow-blue-900/30 transform hover:-translate-y-0.5 transition-all flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed mt-2"
              >
                {isLoading ? (
                   <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                   <>
                     Đăng Nhập Hệ Thống <ArrowRight className="w-4 h-4" />
                   </>
                )}
              </button>
           </form>

           <div className="mt-6 sm:mt-8 text-center">
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/20 border border-white/20 backdrop-blur-sm">
                 <ShieldCheck className="w-3 h-3 text-teal-600" />
                 <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Bảo mật đa lớp</p>
              </div>
           </div>
        </div>
      </div>
    </div>
  );
};
