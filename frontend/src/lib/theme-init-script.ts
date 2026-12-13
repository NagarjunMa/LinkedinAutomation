/**
 * Blocking script that runs in <head> before first paint: applies the stored or system colour
 * scheme to <html> and marks the document as script-enabled so scroll reveals can hide content.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var d=document.documentElement,t=null;try{t=localStorage.getItem('prism-theme')}catch(e){}if(t!=='light'&&t!=='dark'){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}d.classList.remove('light','dark');d.classList.add(t,'js');d.setAttribute('data-theme',t)}catch(e){document.documentElement.classList.add('js')}})();`
