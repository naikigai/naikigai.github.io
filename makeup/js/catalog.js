// Sample product catalogue. Every name and shade here is made up for the demo.
// A real shop would load this from a brand's product data (shade hex values,
// finish, coverage) in the same shape.
window.MT = window.MT || {};
(function () {
  // Foundation shade range: light to deep, C = cool, N = neutral, W = warm.
  const SKIN = [
    ['10C', 'Porcelain', '#F4DCCB'], ['12N', 'Ivory', '#EFD3BC'], ['15W', 'Shell', '#EDCDA9'],
    ['20C', 'Fair rose', '#E6C2AC'], ['22N', 'Light', '#E3BD9C'], ['25W', 'Light warm', '#E0B78E'],
    ['30N', 'Light medium', '#D3A47E'], ['32W', 'Honey', '#D09C6E'], ['35C', 'Medium rose', '#C49478'],
    ['40N', 'Medium', '#BB8A62'], ['45W', 'Golden tan', '#B37E52'], ['50N', 'Tan', '#9F6F4C'],
    ['55W', 'Caramel', '#94613C'], ['60N', 'Deep', '#7B4F35'], ['65C', 'Espresso', '#63402F'],
    ['70N', 'Rich deep', '#4A2F22']
  ];
  const TINT = SKIN.filter((_, i) => i % 2 === 1).map(([c, n, h]) => ['T' + c, n, h]);

  // finish: -0.75 matte, 0 satin, 0.7 dewy/glow, 1 shimmer, 1.4 metallic.
  MT.CATS = [
    { id: 'foundation', name: 'Foundation', hint: 'Evens out skin. Pick the shade that disappears into your jaw.', match: true, products: [
      { id: 'fnd-serum', name: 'Second Skin Serum Foundation', tag: 'Light coverage, dewy', price: 34, finish: 0.7, opacity: 0.5, keep: 0.94, shades: SKIN },
      { id: 'fnd-satin', name: 'Everyday Satin Foundation', tag: 'Medium coverage, satin', price: 38, finish: 0, opacity: 0.72, keep: 0.8, shades: SKIN },
      { id: 'fnd-matte', name: 'Soft Blur Matte Foundation', tag: 'Full coverage, matte', price: 42, finish: -0.75, opacity: 0.88, keep: 0.72, shades: SKIN }
    ] },
    { id: 'tint', name: 'Skin tint', hint: 'Sheer wash of colour that lets freckles show through.', match: true, products: [
      { id: 'tint-glow', name: 'Bare Glow Skin Tint', tag: 'Sheer, glowy', price: 28, finish: 0.9, opacity: 0.32, keep: 0.98, shades: TINT },
      { id: 'tint-spf', name: 'Daily Tint SPF 30', tag: 'Sheer, natural', price: 30, finish: 0.2, opacity: 0.38, keep: 0.96, shades: TINT }
    ] },
    { id: 'blush', name: 'Blush', hint: 'Sits on the apples of the cheeks.', products: [
      { id: 'blush-cream', name: 'Cheek Cream', tag: 'Cream, natural flush', price: 24, finish: 0.3, opacity: 0.3, shades: [
        ['Peach', '#F29A7E'], ['Rose', '#E07A8A'], ['Coral', '#F27560'], ['Mauve', '#C27C8E'], ['Berry', '#B8465F'], ['Terracotta', '#C0634A'], ['Plum', '#8E3B57']] },
      { id: 'blush-powder', name: 'Velvet Powder Blush', tag: 'Powder, matte', price: 22, finish: -0.6, opacity: 0.36, shades: [
        ['Soft pink', '#E8909A'], ['Apricot', '#E8916A'], ['Brick rose', '#B8564E'], ['Deep berry', '#93364E']] }
    ] },
    { id: 'bronzer', name: 'Bronzer', hint: 'Warmth and shape under the cheekbones, temples and jaw.', products: [
      { id: 'bronze-sun', name: 'Sun Sculpt Bronzer', tag: 'Matte powder', price: 26, finish: -0.4, opacity: 0.6, shades: [
        ['Light bronze', '#C08A63'], ['Medium bronze', '#A06A45'], ['Deep bronze', '#7A4A30'], ['Cool contour', '#8C6B5E']] }
    ] },
    { id: 'highlight', name: 'Highlighter', hint: 'Light catching on the high points of the face.', products: [
      { id: 'hl-glow', name: 'Liquid Glow Highlighter', tag: 'Liquid, soft glow', price: 27, finish: 1, opacity: 0.7, shades: [
        ['Pearl', '#F4EDEA'], ['Champagne', '#F5DEC1'], ['Rose gold', '#E9B4A0'], ['Gold', '#E8C27A'], ['Bronze', '#C98E5A']] }
    ] },
    { id: 'lips', name: 'Lipstick', hint: 'Colour follows the shape and texture of your lips.', products: [
      { id: 'lip-matte', name: 'Velvet Matte Lipstick', tag: 'Matte, full colour', price: 22, finish: 0, opacity: 0.93, shades: [
        ['Bare nude', '#B8806E'], ['Rosewood', '#9E5A5A'], ['Classic red', '#B01E2A'], ['Brick', '#9A3B2E'], ['Berry', '#7E2346'], ['Plum', '#5E2440'], ['Coral', '#E0604C'], ['Pink', '#D45C86'], ['Mocha', '#7A4A3C']] },
      { id: 'lip-satin', name: 'Cushion Satin Lipstick', tag: 'Satin, soft sheen', price: 24, finish: 1, opacity: 0.86, shades: [
        ['Petal', '#C77B7E'], ['Cherry', '#A3182E'], ['Terracotta', '#B2523C'], ['Mauve', '#94586B'], ['Fuchsia', '#C0306E'], ['Chocolate', '#5C3328']] },
      { id: 'lip-balm', name: 'Juicy Tinted Balm', tag: 'Sheer, glossy', price: 18, finish: 2, opacity: 0.55, shades: [
        ['Watermelon', '#E0566A'], ['Peach', '#E8876A'], ['Berry', '#9E2C50'], ['Rose', '#C96A7C']] }
    ] },
    { id: 'gloss', name: 'Lip gloss', hint: 'Shine on top of your lips or lipstick.', products: [
      { id: 'gloss-glass', name: 'Glass Shine Gloss', tag: 'High shine', price: 19, finish: 2, opacity: 0.22, shades: [
        ['Clear', '#F2DDD8'], ['Pink', '#E79AAE'], ['Peach', '#EDA17E'], ['Cherry', '#C23048']] }
    ] },
    { id: 'shadow', name: 'Eyeshadow', hint: 'Colour on the lid, fading up toward the brow.', products: [
      { id: 'eye-single', name: 'Silk Eyeshadow', tag: 'Matte and shimmer', price: 16, finish: 0, opacity: 0.72, shades: [
        ['Champagne shimmer', '#E8CFAE', 1], ['Taupe', '#8E7466', -0.5], ['Bronze metal', '#A8693C', 1.4], ['Rose gold', '#C98C7A', 1],
        ['Plum', '#6E3D5C', -0.3], ['Olive', '#6B6A3A', 0.5], ['Navy', '#2E3A5C', -0.3], ['Smoky charcoal', '#3D3638', -0.5]] }
    ] },
    { id: 'liner', name: 'Eyeliner', hint: 'Line along the upper lashes, with or without a wing.', products: [
      { id: 'liner-tight', name: 'Tightline Pencil', tag: 'Thin, no wing', price: 14, opacity: 0.85, style: { th: 0.05, wing: 0, lift: 0 }, shades: [['Black', '#141012'], ['Brown', '#3B2A22']] },
      { id: 'liner-classic', name: 'Classic Liquid Liner', tag: 'Medium, small flick', price: 18, opacity: 0.92, style: { th: 0.08, wing: 0.18, lift: 0.5 }, shades: [['Black', '#141012'], ['Brown', '#3B2A22'], ['Navy', '#1E2A4A']] },
      { id: 'liner-wing', name: 'Statement Wing Liner', tag: 'Bold wing', price: 19, opacity: 0.95, style: { th: 0.11, wing: 0.42, lift: 0.75 }, shades: [['Black', '#141012'], ['Brown', '#3B2A22']] },
      { id: 'liner-smoke', name: 'Smoky Kohl', tag: 'Soft, top and bottom', price: 15, opacity: 0.6, style: { th: 0.13, wing: 0.08, lift: 0.3, lower: true }, shades: [['Black', '#1A1517'], ['Brown', '#3B2A22'], ['Plum', '#3E2033']] }
    ] },
    { id: 'lashes', name: 'Lashes', hint: 'Mascara or false lashes, drawn strand by strand.', products: [
      { id: 'mascara-length', name: 'Lift Lengthening Mascara', tag: 'Mascara, natural length', price: 21, opacity: 0.9, lash: { len: 0.95, n: 46, th: 1, lower: true }, shades: [['Black', '#120E0F'], ['Brown', '#3A2A22']] },
      { id: 'mascara-volume', name: 'Big Volume Mascara', tag: 'Mascara, thick', price: 23, opacity: 0.94, lash: { len: 1.05, n: 58, th: 1.6, lower: true }, shades: [['Black', '#0E0B0C']] },
      { id: 'lash-wispy', name: 'Wispy Strip Lashes', tag: 'False lashes, natural flare', price: 12, opacity: 0.92, lash: { len: 1.25, n: 80, th: 0.9, flare: 0.5 }, shades: [['Black', '#120E0F'], ['Brown', '#2E221C']] },
      { id: 'lash-drama', name: 'Drama Strip Lashes', tag: 'False lashes, full and long', price: 14, opacity: 0.95, lash: { len: 1.5, n: 96, th: 1.1, flare: 0.9 }, shades: [['Black', '#0B0909']] }
    ] },
    { id: 'brows', name: 'Brows', hint: 'Fills sparse areas and sets the brow colour.', products: [
      { id: 'brow-pencil', name: 'Micro Brow Pencil', tag: 'Fine strokes', price: 17, opacity: 0.45, shades: [
        ['Blonde', '#9A7B5B'], ['Soft brown', '#6B4B36'], ['Dark brown', '#3E2A20'], ['Black brown', '#231915']] }
    ] }
  ];

  // One-tap looks: category -> [product id, shade index, intensity]
  MT.LOOKS = [
    { name: 'Natural', items: { tint: ['tint-glow', -1, 1], blush: ['blush-cream', 0, 0.8], lips: ['lip-balm', 3, 0.9], lashes: ['mascara-length', 0, 1], brows: ['brow-pencil', 1, 0.8] } },
    { name: 'Office', items: { foundation: ['fnd-satin', -1, 1], blush: ['blush-powder', 0, 0.8], lips: ['lip-satin', 0, 1], shadow: ['eye-single', 1, 0.7], liner: ['liner-tight', 1, 1], lashes: ['mascara-length', 0, 1], brows: ['brow-pencil', 2, 0.8] } },
    { name: 'Red lip', items: { foundation: ['fnd-matte', -1, 1], lips: ['lip-matte', 2, 1], liner: ['liner-wing', 0, 1], lashes: ['lash-wispy', 0, 1], highlight: ['hl-glow', 1, 0.7], bronzer: ['bronze-sun', 1, 0.6], brows: ['brow-pencil', 2, 0.9] } },
    { name: 'Evening', items: { foundation: ['fnd-satin', -1, 1], shadow: ['eye-single', 7, 1], liner: ['liner-smoke', 0, 1], lashes: ['lash-drama', 0, 1], lips: ['lip-satin', 3, 0.9], gloss: ['gloss-glass', 0, 0.8], highlight: ['hl-glow', 1, 0.8], bronzer: ['bronze-sun', 1, 0.7] } }
  ];
})();
