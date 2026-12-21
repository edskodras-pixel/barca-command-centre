// The Python launcher serves the website and API from one local address.
window.BARCA_API_BASE = "/?";

// Load the optional visual J.A.R.V.I.S. layer on both the website and Python desktop edition.
(() => {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'jarvis.css';
  document.head.appendChild(css);
  const script = document.createElement('script');
  script.src = 'jarvis.js';
  script.defer = true;
  document.head.appendChild(script);
})();
