(() => {
  const snapshot = window.CATALOG;
  const version = snapshot && crypto.subtle
    ? crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(snapshot)))
      .then(hash => Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join(''))
      .catch(() => null)
    : Promise.resolve(null);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const preview = local && new URLSearchParams(location.search).has('catalog-preview');
  function cart() {
    return window.LV?.items().map(item => ({id:item.id, variant:item.v, qty:item.q})) || [];
  }
  function showCards(container, cards, closeChat) {
    for (const card of Array.isArray(cards) ? cards.slice(0, 2) : []) {
      const index = snapshot?.products.findIndex(product => product.id === card.id) ?? -1;
      const product = snapshot?.products[index];
      const variant = product?.vs.findIndex(row => row.v === card.variant);
      const stockVariant = snapshot?.stock.some(row => row.id === card.id && (row.v || '') === card.variant);
      if (!product || (variant < 0 && !stockVariant && (product.vs.length || card.variant))) continue;
      const article = document.createElement('article');
      article.className = 'consultant-product';
      if (product.img.includes(card.image) && /^img\/[\w./-]+$/i.test(card.image) && !card.image.includes('..')) {
        const image = document.createElement('img');
        image.src = card.image;
        image.alt = product.name;
        image.loading = 'lazy';
        image.addEventListener('error', () => image.remove(), {once:true});
        article.append(image);
      }
      const body = document.createElement('div');
      for (const [tag, value] of [['strong', product.name], ['span', card.size], ['b', card.price], ['span', card.availability], ['span', card.qualifier]]) {
        if (!value) continue;
        const line = document.createElement(tag);
        line.textContent = value;
        body.append(line);
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Подробнее';
      button.addEventListener('click', () => {
        closeChat();
        document.querySelector('.chip[data-f=""]')?.click();
        const target = document.querySelector('#cards [data-i="' + index + '"]');
        const select = target?.querySelector('.bv');
        if (select && variant >= 0) select.value = String(variant);
        target?.scrollIntoView({block:'center', inline:'center'});
      });
      body.append(button);
      article.append(body);
      container.append(article);
    }
  }
  window.ConsultantCatalog = {version, cart, preview, showCards};
})();
