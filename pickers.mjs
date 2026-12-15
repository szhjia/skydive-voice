// The native select remains the source for values, translated labels and changes.
export function alternatives(select) {
  return Array.from(select.options).filter(option => option.value !== select.value);
}

export function placement(rect, height, topInset, count) {
  const below = height - rect.bottom - 12;
  const above = rect.top - topInset - 12;
  const up = below < Math.min(5, count) * 32 + 10 && above > below;
  return {up, maxHeight: Math.max(42, Math.min(298, up ? above : below))};
}

export function attachPicker(select) {
  const doc = select.ownerDocument;
  const host = doc.createElement('div');
  host.className = 'picker ' + select.id + '-picker';
  const button = doc.createElement('button');
  button.type = 'button';
  button.id = select.id + '-trigger';
  button.setAttribute('role', 'combobox');
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  const list = doc.createElement('div');
  list.id = select.id + '-options';
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  button.setAttribute('aria-controls', list.id);
  const label = select.labels[0];
  if (label) label.htmlFor = button.id;
  select.hidden = true;
  select.after(host);
  host.append(button, list);

  let active = -1, choices = [];
  function close() {
    list.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    button.removeAttribute('aria-activedescendant');
    doc.removeEventListener('pointerdown', outside, true);
    doc.defaultView.removeEventListener('resize', close);
  }
  function outside(event) {
    if (!host.contains(event.target)) close();
  }
  function highlight(index) {
    list.children[active]?.classList.remove('active');
    active = index;
    const row = list.children[index];
    row.classList.add('active');
    button.setAttribute('aria-activedescendant', row.id);
    row.scrollIntoView({block:'nearest'});
  }
  function choose(index) {
    if (select.disabled || !choices[index]) return;
    select.value = choices[index].value;
    close();
    select.dispatchEvent(new Event('change', {bubbles:true}));
  }
  function open(last = false) {
    choices = alternatives(select);
    if (select.disabled || !choices.length) return;
    const inset = doc.documentElement.classList.contains('desktop') ? 32 : 0;
    const {up, maxHeight} = placement(button.getBoundingClientRect(), doc.defaultView.innerHeight, inset, choices.length);
    list.classList.toggle('above', up);
    list.style.maxHeight = maxHeight + 'px';
    list.replaceChildren(...choices.map((option, i) => {
      const row = doc.createElement('div');
      row.setAttribute('role', 'option');
      row.id = list.id + '-' + i;
      row.textContent = option.textContent;
      row.addEventListener('pointermove', () => { if (i !== active) highlight(i); });
      row.addEventListener('click', () => choose(i));
      return row;
    }));
    list.hidden = false;
    button.focus({preventScroll:true});
    button.setAttribute('aria-expanded', 'true');
    highlight(last ? choices.length - 1 : 0);
    doc.addEventListener('pointerdown', outside, true);
    doc.defaultView.addEventListener('resize', close);
  }
  button.addEventListener('click', () => list.hidden ? open() : close());
  list.addEventListener('mousedown', event => event.preventDefault());
  button.addEventListener('blur', close);
  button.addEventListener('keydown', event => {
    const key = event.key;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      const down = key === 'ArrowDown';
      if (list.hidden) open(!down);
      else highlight((active + (down ? 1 : -1) + choices.length) % choices.length);
    } else if (!list.hidden && (key === 'Home' || key === 'End')) {
      highlight(key === 'Home' ? 0 : choices.length - 1);
    } else if (!list.hidden && (key === 'Enter' || key === ' ')) {
      choose(active);
    } else if (!list.hidden && key === 'Escape') {
      close();
    } else if (key.length === 1 && key !== ' ') {
      if (list.hidden) open();
      const index = choices.findIndex(o => o.textContent.toLowerCase().startsWith(key.toLowerCase()));
      if (index >= 0) highlight(index);
    } else return;
    event.preventDefault();
  });
  return function sync() {
    if (select.disabled) close();
    button.disabled = select.disabled;
    button.textContent = select.selectedOptions[0].textContent;
    const name = label?.textContent || select.getAttribute('aria-label');
    button.setAttribute('aria-label', name);
    list.setAttribute('aria-label', name);
  };
}
