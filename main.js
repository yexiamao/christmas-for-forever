(() => {
  'use strict';

  const BLESSINGS = [
    {
      tag: '红丝带礼物盒 · 暖炉祝福',
      recipient: '致 ꒰ঌForeverɞ',
      title: '꒰ঌForeverɞ，愿炉火常暖，雪落无忧，圣诞快乐',
      body: '窗外大雪纷飞，屋内炉火正旺。愿这一年所有的奔波都在今夜化作温柔的星光，愿 ꒰ঌForeverɞ 所盼皆如期，所行皆坦途。'
    },
    {
      tag: '松林绿礼物盒 · 冬夜心愿',
      recipient: '致 ꒰ঌForeverɞ',
      title: '雪落满窗，愿 ꒰ঌForeverɞ 岁岁常欢愉',
      body: '壁炉里的每一朵火星，都是写给冬夜的诗。愿你在寒冷的季节里，永远有热可可、有暖灯火，也有满怀的爱与好消息。'
    },
    {
      tag: '鎏金礼物盒 · 星辰祈愿',
      recipient: '致 ꒰ঌForeverɞ',
      title: '圣诞树下有惊喜，愿你未来每一步皆光明',
      body: '愿伯利恒的星光照亮 ꒰ঌForeverɞ 新一年的每一个灵感与梦想，平安喜乐，万事胜意，好运常伴左右。'
    },
    {
      tag: '午夜蓝礼物盒 · 温柔寄语',
      recipient: '致 ꒰ঌForeverɞ',
      title: '冬日可爱，人间值得，Merry Christmas',
      body: '哪怕窗外风雪再大，总有一盏灯为你亮着。愿 ꒰ঌForeverɞ 永远保持热爱，被世界温柔以待，圣诞夜平安顺遂！'
    }
  ];

  let currentBlessingIdx = 0;
  let customState = { ...BLESSINGS[0] };
  let toastTimer = null;

  const canvas = document.getElementById('scene-canvas');
  const bannerTitle = document.getElementById('banner-title');
  const bannerSub = document.getElementById('banner-sub');
  const toastEl = document.getElementById('toast');

  const btnAudio = document.getElementById('btn-audio');
  const audioIcon = document.getElementById('audio-icon');
  const audioLabel = document.getElementById('audio-label');
  const btnLights = document.getElementById('btn-lights');
  const lightsLabel = document.getElementById('lights-label');
  const btnStoke = document.getElementById('btn-stoke');
  const btnSnow = document.getElementById('btn-snow');
  const snowLabel = document.getElementById('snow-label');
  const btnCard = document.getElementById('btn-card');
  const btnSnapshot = document.getElementById('btn-snapshot');
  const controlDock = document.querySelector('.control-dock');
  const btnHideDock = document.getElementById('btn-hide-dock');
  const btnShowDock = document.getElementById('btn-show-dock');

  const modal = document.getElementById('blessing-modal');
  const modalClose = document.getElementById('modal-close');
  const cardTag = document.getElementById('card-tag');
  const cardHeading = document.getElementById('card-heading');
  const cardBody = document.getElementById('card-body');
  const cardEditor = document.getElementById('card-editor');
  const inputRecipient = document.getElementById('input-recipient');
  const inputTitle = document.getElementById('input-title');
  const inputBody = document.getElementById('input-body');
  const btnToggleEdit = document.getElementById('btn-toggle-edit');
  const btnNextBlessing = document.getElementById('btn-next-blessing');
  const btnApplyCard = document.getElementById('btn-apply-card');

  const audio = new window.CozyAudioEngine();

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('visible');
    }, 2600);
  }

  function renderBanner(data) {
    bannerTitle.textContent = data.title;
    bannerSub.textContent = `${data.recipient} · 点击壁炉添柴、轻触圣诞树点亮星光、拆开树下礼物`;
  }

  function openBlessingModal(index, startInEditMode = false) {
    if (typeof index === 'number') {
      currentBlessingIdx = index % BLESSINGS.length;
      customState = { ...BLESSINGS[currentBlessingIdx] };
    }
    cardTag.textContent = customState.tag || '专属圣诞祝福卡';
    cardHeading.textContent = customState.title;
    cardBody.textContent = customState.body;

    inputRecipient.value = customState.recipient;
    inputTitle.value = customState.title;
    inputBody.value = customState.body;

    cardEditor.hidden = !startInEditMode;
    btnToggleEdit.textContent = startInEditMode ? '收起编辑' : '自定义祝福';
    modal.hidden = false;
  }

  function closeBlessingModal() {
    modal.hidden = true;
  }

  const scene = new window.ChristmasRoomScene(canvas, {
    onGiftOpen(blessingIndex) {
      audio.playChime();
      // Delay modal slightly so user enjoys the ribbon loosening & lid popping open!
      setTimeout(() => {
        openBlessingModal(blessingIndex, false);
      }, 520);
    },
    onStoke() {
      audio.boostCrackle();
      showToast('🔥 添了一块新木柴，炉火更旺、房间更暖了');
    },
    onTreeClick() {
      audio.playChime();
      showToast('✨ 圣诞树洒下了一阵金色星尘');
    },
    onCocoaClick() {
      showToast('☕ 热可可冒出香甜的热气，冬夜真暖和');
    },
    onSnowChange(mode) {
      snowLabel.textContent = mode.name;
      showToast(`❄️ 窗外雪势已切换为：${mode.name}`);
    }
  });

  // Control Dock Handlers
  btnAudio.addEventListener('click', () => {
    const active = audio.toggle();
    btnAudio.classList.toggle('active', active);
    audioIcon.textContent = active ? '🔊' : '🔇';
    audioLabel.textContent = active ? '炉火与八音盒播放中' : '开启炉火与八音盒';
    showToast(active ? '🎵 已开启壁炉噼啪声与《平安夜》八音盒' : '🔇 已静音');
  });

  btnLights.addEventListener('click', () => {
    const mode = scene.cycleLightMode();
    lightsLabel.textContent = mode.name;
    audio.playChime();
    showToast(`✨ 圣诞树灯光切换为：${mode.name}`);
  });

  btnStoke.addEventListener('click', () => {
    scene.stokeFire();
  });

  btnSnow.addEventListener('click', () => {
    const mode = scene.cycleSnowMode();
    snowLabel.textContent = mode.name;
    showToast(`❄️ 窗外雪势切换为：${mode.name}`);
  });

  btnCard.addEventListener('click', () => {
    openBlessingModal(null, true);
  });

  btnSnapshot.addEventListener('click', () => {
    const url = scene.exportPostcardDataURL(customState.title, `${customState.recipient} · Merry Christmas`);
    const link = document.createElement('a');
    link.download = 'cozy-christmas-postcard.png';
    link.href = url;
    link.click();
    showToast('📷 已保存高清圣诞明信片 PNG');
  });

  btnHideDock.addEventListener('click', () => {
    controlDock.classList.add('collapsed');
    btnShowDock.hidden = false;
  });

  btnShowDock.addEventListener('click', () => {
    controlDock.classList.remove('collapsed');
    btnShowDock.hidden = true;
  });

  // Modal Handlers
  modalClose.addEventListener('click', closeBlessingModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeBlessingModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.hidden) closeBlessingModal();
  });

  btnToggleEdit.addEventListener('click', () => {
    const willShow = cardEditor.hidden;
    cardEditor.hidden = !willShow;
    btnToggleEdit.textContent = willShow ? '收起编辑' : '自定义祝福';
  });

  btnNextBlessing.addEventListener('click', () => {
    currentBlessingIdx = (currentBlessingIdx + 1) % BLESSINGS.length;
    customState = { ...BLESSINGS[currentBlessingIdx] };
    cardTag.textContent = customState.tag;
    cardHeading.textContent = customState.title;
    cardBody.textContent = customState.body;
    inputRecipient.value = customState.recipient;
    inputTitle.value = customState.title;
    inputBody.value = customState.body;
    audio.playChime();
  });

  btnApplyCard.addEventListener('click', () => {
    const recipient = inputRecipient.value.trim() || '致最珍贵的你';
    const title = inputTitle.value.trim() || '愿炉火常暖，雪落无忧，圣诞快乐';
    const body = inputBody.value.trim() || BLESSINGS[0].body;
    customState = {
      tag: '专属定制祝福卡',
      recipient,
      title,
      body
    };
    renderBanner(customState);
    closeBlessingModal();
    audio.playChime();
    showToast('💌 已更新你的专属圣诞祝福');
  });

  // Initial render
  renderBanner(customState);
})();
