/* Installation de l'application sur l'écran d'accueil (Android, iPhone/iPad), le Dock (Mac) ou le bureau (Windows).
   Chrome, Edge et Android proposent l'installation en un clic (événement beforeinstallprompt) ; Safari (iPhone, Mac)
   n'a pas d'API : on affiche alors les étapes à suivre. */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Icon, Modal } from './ui';

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: PromptEvent | null = null;
let installed = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** À appeler au démarrage, avant le rendu : l'événement d'installation arrive très tôt. */
export function setupInstall() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as PromptEvent; emit(); });
  window.addEventListener('appinstalled', () => { deferred = null; installed = true; emit(); });
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
  }
}

const standalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

type Platform = 'ios' | 'ios-other' | 'mac-safari' | 'android' | 'firefox' | 'desktop';
function platform(): Platform {
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) return /CriOS|FxiOS|EdgiOS/.test(ua) ? 'ios-other' : 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) return 'mac-safari';
  return 'desktop';
}

/** État de l'installation : déjà installée, installation en un clic possible, plateforme. */
export function useInstall() {
  const ready = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => !!deferred);
  const [isApp, setIsApp] = useState(standalone);
  useEffect(() => {
    const m = window.matchMedia('(display-mode: standalone)');
    const on = () => setIsApp(standalone());
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return {
    hidden: isApp || installed, oneClick: ready, platform: platform(),
    prompt: async () => {
      if (!deferred) return false;
      const e = deferred;
      await e.prompt();
      const { outcome } = await e.userChoice;
      deferred = null; emit();
      return outcome === 'accepted';
    },
  };
}

const Step = ({ n, children }: { n: number; children: React.ReactNode }) => (
  <li className="inst-step"><span className="inst-n">{n}</span><span>{children}</span></li>
);
const Kbd = ({ children }: { children: React.ReactNode }) => <b className="inst-k">{children}</b>;

function Steps({ p }: { p: Platform }) {
  if (p === 'ios') return <ol className="inst-steps">
    <Step n={1}>Touchez le bouton <Kbd><Icon name="share" size={16} /> Partager</Kbd> en bas de Safari (en haut sur iPad).</Step>
    <Step n={2}>Faites défiler et touchez <Kbd><Icon name="plusSquare" size={16} /> Sur l’écran d’accueil</Kbd>.</Step>
    <Step n={3}>Touchez <Kbd>Ajouter</Kbd> : l’icône MizanFlow apparaît sur votre écran d’accueil.</Step>
  </ol>;
  if (p === 'ios-other') return <ol className="inst-steps">
    <Step n={1}>Touchez le bouton <Kbd><Icon name="share" size={16} /> Partager</Kbd> du navigateur (à côté de la barre d’adresse).</Step>
    <Step n={2}>Touchez <Kbd><Icon name="plusSquare" size={16} /> Sur l’écran d’accueil</Kbd>, puis <Kbd>Ajouter</Kbd>.</Step>
    <Step n={3}>Si l’option n’apparaît pas, ouvrez cette page dans <b>Safari</b> et recommencez.</Step>
  </ol>;
  if (p === 'mac-safari') return <ol className="inst-steps">
    <Step n={1}>Dans la barre de menus, ouvrez <Kbd>Fichier</Kbd> (ou le bouton <Kbd><Icon name="share" size={16} /> Partager</Kbd> de Safari).</Step>
    <Step n={2}>Choisissez <Kbd>Ajouter au Dock…</Kbd>, puis <Kbd>Ajouter</Kbd>.</Step>
    <Step n={3}>MizanFlow s’ouvre ensuite depuis le Dock et le Launchpad, comme une application. (Safari 17 ou plus récent, macOS Sonoma.)</Step>
  </ol>;
  if (p === 'android') return <ol className="inst-steps">
    <Step n={1}>Ouvrez le menu du navigateur <Kbd>⋮</Kbd> (en haut à droite).</Step>
    <Step n={2}>Touchez <Kbd>Installer l’application</Kbd> ou <Kbd>Ajouter à l’écran d’accueil</Kbd>.</Step>
    <Step n={3}>Confirmez : l’icône MizanFlow apparaît sur votre écran d’accueil.</Step>
  </ol>;
  if (p === 'firefox') return <ol className="inst-steps">
    <Step n={1}>Firefox sur ordinateur ne permet pas d’installer d’application.</Step>
    <Step n={2}>Ouvrez cette page dans <b>Google Chrome</b>, <b>Microsoft Edge</b> ou <b>Safari</b> (Mac), puis cliquez de nouveau sur « Installer l’application ».</Step>
  </ol>;
  return <ol className="inst-steps">
    <Step n={1}>Cliquez sur l’icône d’installation <Kbd><Icon name="download" size={16} /></Kbd> à droite de la barre d’adresse,</Step>
    <Step n={2}>ou ouvrez le menu <Kbd>⋮</Kbd> du navigateur et choisissez <Kbd>Installer MizanFlow</Kbd> (Chrome : rubrique « Caster, enregistrer et partager » ; Edge : rubrique « Applications »).</Step>
    <Step n={3}>MizanFlow s’ouvre ensuite dans sa propre fenêtre, depuis le bureau ou la barre des tâches.</Step>
  </ol>;
}

const WHERE: Record<Platform, string> = {
  ios: 'sur votre iPhone ou iPad', 'ios-other': 'sur votre iPhone ou iPad', 'mac-safari': 'sur votre Mac',
  android: 'sur votre téléphone Android', firefox: 'sur votre ordinateur', desktop: 'sur votre ordinateur',
};

/**
 * Bouton « Installer l'application » : installation directe quand le navigateur le permet, sinon les étapes.
 * Masqué quand l'application est déjà ouverte en mode installé.
 */
export function InstallButton({ variant = 'top', onDone }: { variant?: 'top' | 'menu' | 'block'; onDone?: () => void }) {
  const inst = useInstall();
  const [help, setHelp] = useState(false);
  if (inst.hidden) return null;
  const click = async () => {
    if (inst.oneClick) { await inst.prompt(); onDone?.(); } else setHelp(true);
  };
  const label = 'Installer l’application';
  return (
    <>
      {variant === 'top' && <button className="btn btn-ghost btn-sm install-top" onClick={click} aria-label={label} title={label}><Icon name="download" size={17} /><span className="install-txt">Installer l’app</span></button>}
      {variant === 'menu' && <button className="drop-item" onClick={click}><Icon name="download" size={18} />{label}</button>}
      {variant === 'block' && <button type="button" className="btn btn-ghost btn-block" onClick={click}><Icon name="download" size={18} />{label}</button>}
      {help && (
        <Modal title="Installer MizanFlow" onClose={() => { setHelp(false); onDone?.(); }} footer={<button className="btn btn-green" onClick={() => { setHelp(false); onDone?.(); }}>J’ai compris</button>}>
          <div className="inst-head">
            <img src="/icons/icon-192.png" alt="" width={56} height={56} />
            <p style={{ margin: 0 }}>Ajoutez MizanFlow {WHERE[inst.platform]} pour l’ouvrir en un geste, {inst.platform === 'ios' || inst.platform === 'ios-other' || inst.platform === 'android' ? 'en plein écran' : 'dans sa propre fenêtre'}, comme une application.</p>
          </div>
          <Steps p={inst.platform} />
        </Modal>
      )}
    </>
  );
}
