// BCP 47 language matching. The macOS WebView exposes the preferred app languages.
export function resolveLanguage(preferences = []) {
  for (const tag of preferences) {
    try {
      const {language} = new Intl.Locale(tag);
      if (['en', 'zh', 'ja', 'ko'].includes(language)) return language;
    } catch { /* Ignore malformed preferences. */ }
  }
  return 'en';
}

export const messages = {
  en: {
    silent:'No audio signal received.',
    checking:'Checking…', verified:'API key verified and saved', removed:'API key removed', demoSaved:'Demo only · Key not verified',
    connect:'Connect', disconnect:'Disconnect', off:'CLI speech off', on:'CLI connected', standby:'CLI ready · reconnect on demand',
    preference:'Could not save the voice.', storage:'Allow site storage to save your key.',
    language: 'Language',
    key: 'OpenAI API key', stored: 'Saved in Keychain', session: 'Saved for this session',
    save: 'Save', clear: 'Remove', voice: 'Voice', test: 'Test voice', stop: 'Stop', play: 'Play',
    sample: 'Hi, I’m your Skydive voice assistant.',
    mock: 'Demo · Test tone only', cost: 'AI voice · API charges apply', init: 'Unable to start the local service.',
    connecting: 'Connecting…', generating: 'Creating voice…', playing: 'Playing…',
    invalid: 'Enter an API key without spaces.', keychain: 'Could not access Keychain. Check access and try again.',
    auth: 'API key rejected. Check your key and try again.', permission: 'Check your model access.', quota: 'Check your API balance.',
    rate: 'Rate limit reached. Try again later.', network: 'Connection failed. Check your network.',
    capability: 'This browser does not support voice playback.', audio: 'Could not play this audio.',
    failure: 'Could not generate speech.', offline: 'Local notifications unavailable.'
  },
  zh: {
    silent:'未检测到语音信号。',
    checking:'验证中…', verified:'API 密钥已验证并保存', removed:'已移除 API 密钥', demoSaved:'模拟保存成功，未验证密钥',
    connect:'连接', disconnect:'断开', off:'命令行播报未开启', on:'命令行播报已连接', standby:'命令行待命 · 下次播报时连接',
    preference:'声音设置保存失败。', storage:'请允许此网站使用本地存储后再保存密钥。',
    language: '语言',
    key: 'OpenAI API 密钥', stored: '已存入钥匙串', session: '已保存，仅本次有效',
    save: '保存', clear: '移除', voice: '声音', test: '试听', stop: '停止', play: '播放',
    sample: 'Hi，我是你的 Skydive 语音助手。',
    mock: '模拟模式 · 仅播放测试音', cost: 'AI 语音 · 按 API 计费', init: '无法启动本地服务。',
    connecting: '正在连接…', generating: '正在生成语音…', playing: '正在播放…',
    invalid: '请输入不含空格的 API 密钥。', keychain: '无法访问钥匙串，请检查权限后重试。',
    auth: 'API 密钥验证失败，请检查后重试。', permission: '请检查模型权限。', quota: '请检查 API 余额。',
    rate: '请求过于频繁，请稍后重试。', network: '连接失败，请检查网络。',
    capability: '当前浏览器不支持语音播放。', audio: '无法播放这段音频。',
    failure: '无法生成语音。', offline: '本地通知暂不可用。'
  },
  ja: {
    silent:'音声信号を受信できませんでした。',
    checking:'確認中…', verified:'API キーを確認して保存しました', removed:'API キーを削除しました', demoSaved:'デモ保存のみ · キーは未確認です',
    connect:'接続', disconnect:'切断', off:'CLI 読み上げオフ', on:'CLI 接続済み', standby:'CLI 待機中 · 次回に再接続',
    preference:'声の設定を保存できません。', storage:'キーを保存するにはサイトのストレージを許可してください。',
    language: '言語',
    key: 'OpenAI API キー', stored: 'キーチェーンに保存済み', session: 'このセッションのみ保存済み',
    save: '保存', clear: '削除', voice: '声', test: '試聴', stop: '停止', play: '再生',
    sample: 'こんにちは、Skydive の音声アシスタントです。',
    mock: 'デモ · テスト音のみ', cost: 'AI 音声 · API 利用料がかかります', init: 'ローカルサービスを開始できません。',
    connecting: '接続中…', generating: '音声を生成中…', playing: '再生中…',
    invalid: '空白を含まない API キーを入力してください。', keychain: 'キーチェーンのアクセス権を確認してください。',
    auth: 'API キーの認証に失敗しました。キーを確認してください。', permission: 'モデルの利用権限を確認してください。', quota: 'API の残高を確認してください。',
    rate: 'しばらく待ってからお試しください。', network: 'ネットワーク接続を確認してください。',
    capability: 'このブラウザは音声再生に対応していません。', audio: '音声を再生できません。',
    failure: '音声を生成できません。', offline: 'ローカル通知を利用できません。'
  },
  ko: {
    silent:'오디오 신호가 감지되지 않았습니다.',
    checking:'확인 중…', verified:'API 키를 확인하고 저장했습니다', removed:'API 키를 삭제했습니다', demoSaved:'데모 저장 · 키는 확인하지 않았습니다',
    connect:'연결', disconnect:'연결 해제', off:'CLI 음성 꺼짐', on:'CLI 연결됨', standby:'CLI 대기 중 · 다음 요청 시 연결',
    preference:'목소리 설정을 저장할 수 없습니다.', storage:'키를 저장하려면 사이트 저장소를 허용하세요.',
    language: '언어',
    key: 'OpenAI API 키', stored: '키체인에 저장됨', session: '이 세션에만 저장됨',
    save: '저장', clear: '삭제', voice: '목소리', test: '미리 듣기', stop: '중지', play: '재생',
    sample: '안녕하세요, Skydive 음성 도우미입니다.',
    mock: '데모 · 테스트음만 재생', cost: 'AI 음성 · API 요금 부과', init: '로컬 서비스를 시작할 수 없습니다.',
    connecting: '연결 중…', generating: '음성 생성 중…', playing: '재생 중…',
    invalid: '공백 없이 API 키를 입력하세요.', keychain: '키체인 접근 권한을 확인하세요.',
    auth: 'API 키 인증에 실패했습니다. 키를 확인하세요.', permission: '모델 접근 권한을 확인하세요.', quota: 'API 잔액을 확인하세요.',
    rate: '잠시 후 다시 시도하세요.', network: '네트워크 연결을 확인하세요.',
    capability: '이 브라우저에서는 음성 재생을 지원하지 않습니다.', audio: '오디오를 재생할 수 없습니다.',
    failure: '음성을 생성할 수 없습니다.', offline: '로컬 알림을 사용할 수 없습니다.'
  }
};

export function messageFor(code, language = 'en') {
  const t = messages[language] || messages.en;
  return ({key:t.invalid, keychain:t.keychain, storage:t.storage, '401':t.auth, '403':t.permission, '404':t.permission,
    '429':t.rate, insufficient_quota:t.quota, network:t.network, timeout:t.network,
    capability:t.capability, audio:t.audio, silent:t.silent, offline:t.offline, preference:t.preference})[code] || t.failure;
}
