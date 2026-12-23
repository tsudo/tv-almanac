// A button that opens a short list below it. Leaving the list or Escape closes it.

/** The list is the element right after the button. `first` picks what the highlight lands on. Returns a function that closes it. */
export function startMenu(button, first) {
  const list = button.nextElementSibling;
  const open = (value) => {
    list.hidden = !value;
    button.setAttribute('aria-expanded', String(value));
  };
  const close = () => {
    if (list.contains(document.activeElement)) button.focus(); // hiding a focused item loses the remote's place
    open(false);
  };
  button.addEventListener('click', () => {
    if (!list.hidden) {
      close();
      return;
    }
    open(true);
    first(list).focus();
  });
  button.parentElement.addEventListener('focusout', (e) => {
    if (!button.parentElement.contains(e.relatedTarget)) open(false);
  });
  button.parentElement.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  return close;
}
