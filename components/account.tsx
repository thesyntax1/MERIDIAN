"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, CircleAlert, Database, FileCheck2, Fingerprint, LockKeyhole, LogOut, ShieldCheck } from "lucide-react";
import { PageHeading, SectionTitle, TextLink } from "./ui";
import { useWorkspace } from "./workspace";

export function AccountPage() {
  const { snapshot, signupAllowed, authenticate } = useWorkspace();
  const [mode, setMode] = useState<"login" | "register">("register");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isRegister = mode === "register" && signupAllowed === true;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setError("");
    setBusy(true);
    try {
      await authenticate(isRegister ? "register" : "login", { name: String(data.get("name") ?? ""), email: String(data.get("email") ?? ""), password: String(data.get("password") ?? "") });
      form.reset();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Oturum işlemi tamamlanamadı."); }
    finally { setBusy(false); }
  }

  async function logout() {
    if (busy) return;
    setError("");
    setBusy(true);
    try { await authenticate("logout"); setMode("login"); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Oturum kapatılamadı."); }
    finally { setBusy(false); }
  }

  return <div className="page-flow">
    <PageHeading eyebrow="ÇALIŞMA ALANI HESABI" title="Özel çalışma alanı" subtitle="Dosyalarınızı örnek veriden ayrı bir hesapta yönetin." />
    <div className="board-grid account-grid">
      <section className="panel account-panel">
        {snapshot ? <>
          <SectionTitle title={snapshot.workspace.name} caption="Açık oturum" /><div className="account-body">
            <dl className="detail-list"><div><dt>Hesap</dt><dd>{snapshot.workspace.email}</dd></div><div><dt>Etkin veri türleri</dt><dd>{snapshot.history.filter((item) => item.active).length} / 3</dd></div></dl>
            {error && <div className="upload-error" role="alert"><CircleAlert size={17} />{error}</div>}
            <div className="account-actions"><Link prefetch={false} className="button button-primary" href="/entegrasyonlar#dosyalar">Veri dosyalarını aç<ArrowRight size={15} /></Link><button type="button" className="button button-neutral" disabled={busy} onClick={logout}><LogOut size={15} /> {busy ? "Kapatılıyor…" : "Oturumu kapat"}</button></div>
          </div>
        </> : <>
          <SectionTitle title={isRegister ? "Yeni çalışma alanı oluştur" : "Çalışma alanına giriş"} caption="Her hesap yalnızca kendi çalışma alanının kayıtlarına erişir." />
          <div className="account-body">
            {signupAllowed === true && <div className="segmented" aria-label="Hesap işlemi"><button type="button" aria-pressed={isRegister} disabled={busy} onClick={() => { setMode("register"); setError(""); }}>Alan oluştur</button><button type="button" aria-pressed={!isRegister} disabled={busy} onClick={() => { setMode("login"); setError(""); }}>Oturum aç</button></div>}
            <form className="account-form" method="post" action="/api/workspace" onSubmit={submit}>
              {isRegister && <label className="field-label"><span>Çalışma alanı adı</span><input name="name" required minLength={2} maxLength={70} autoComplete="organization" placeholder="Örn. Atlas Operasyon" /></label>}
              <label className="field-label"><span>E-posta</span><input name="email" type="email" required maxLength={254} autoComplete="username" placeholder="ornek@magaza.example" /></label>
              <label className="field-label"><span>Parola</span><input key={mode} name="password" type="password" required minLength={isRegister ? 12 : 1} maxLength={128} autoComplete={isRegister ? "new-password" : "current-password"} placeholder={isRegister ? "En az 12 karakter" : "Parolanız"} /></label>
              {error && <div role="alert" className="upload-error"><CircleAlert size={17} />{error}</div>}
              <div className="account-actions"><button type="submit" className="button button-primary" disabled={busy || signupAllowed === null}><LockKeyhole size={15} />{busy ? "İşleniyor…" : isRegister ? "Çalışma alanını oluştur" : "Oturum aç"}</button><TextLink href="/genel-bakis">Örnek rapora dön</TextLink></div>
            </form>
          </div>
        </>}
      </section>
      <aside className="panel account-aside">
        <span className="section-icon"><ShieldCheck size={23} /></span><div className="intel-eyebrow">MERIDIAN · PİLOT ALAN</div><h2>Kendi veriniz, kendi alanınız.</h2>
        <ul><li><Database size={16} /> Satış, stok ve ödeme dosyaları sunucuda kayıtlı</li><li><FileCheck2 size={16} /> Dosya doğrulaması ve kaynak sürümü</li><li><Fingerprint size={16} /> Başka bir çalışma alanından ayrı kayıtlar</li></ul>
        <p>Önizlemede yalnızca test verisi kullanın. Bu pilotta e-posta doğrulama, parola kurtarma ve ekip daveti yoktur.</p>
      </aside>
    </div>
  </div>;
}
