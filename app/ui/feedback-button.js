/* The round button that opens Duty Assistant. It lives outside #view so live
   redraws leave the open assistant alone. Problem reports and suggestions go
   through the assistant, which sends them after the member confirms. */

const ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H9l-4.5 2.5 1.2-4.2A7.5 7.5 0 0 1 12.5 4 7.5 7.5 0 0 1 20 11.5Z"/><path d="M9 10h7M9 13.5h4.5"/></svg>';

let button = null, openAssistant = null;

export function syncFeedbackButton(show, assistant = null) {
  openAssistant = assistant;
  if (show && !button) {
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'feedback-button assistant-launch';
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-label', 'Open Duty Assistant');
    button.title = 'Open Duty Assistant';
    button.innerHTML = ICON;
    button.addEventListener('click', () => openAssistant?.());
    document.body.appendChild(button);
  }
  if (button) button.hidden = !show || !openAssistant;
}
