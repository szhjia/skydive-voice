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
    connect:'Connect', disconnect:'Disconnect', off:'CLI speech off', on:'CLI connected', standby:'CLI ready · reconnect on demand',
    preference:'Could not save the voice.',
    language: 'Language', intro: 'A voice alert when Skydive finishes a task.',
    key: 'OpenAI API key', placeholder: 'Enter API key', stored: 'Saved in Keychain', session: 'Saved for this session',
    save: 'Save', clear: 'Remove', voice: 'Voice', test: 'Test voice', stop: 'Stop', play: 'Play',
    sample: 'Hi, I’m your Skydive voice assistant.', alert: 'Your task is complete.', preview: 'Test alert', use: 'Use for notifications', used: 'Notification saved.',
    mock: 'Offline tone', cost: 'AI voice · API charges apply', init: 'Unable to start the local service.',
    connecting: 'Connecting…', generating: 'Creating voice…', playing: 'Playing…',
    invalid: 'Enter an API key without spaces.', keychain: 'Could not access Keychain. Check access and try again.',
    auth: 'Check your OpenAI API key.', permission: 'Check your model access.', quota: 'Check your API balance.',
    rate: 'Rate limit reached. Try again later.', network: 'Connection failed. Check your network.',
    capability: 'WebRTC and audio recording are required.', audio: 'Could not play this audio.',
    failure: 'Could not generate the alert.', cache: 'Could not save this recording.', offline: 'Local notifications unavailable.'
  },
  zh: {
    connect:'连接', disconnect:'断开', off:'命令行播报未开启', on:'命令行播报已连接', standby:'命令行待命 · 下次播报时连接',
    preference:'声音设置保存失败。',
    language: '语言', intro: 'Skydive 完成任务时，用语音提醒你。',
    key: 'OpenAI API 密钥', placeholder: '输入 API 密钥', stored: '已存入钥匙串', session: '已保存，仅本次有效',
    save: '保存', clear: '移除', voice: '声音', test: '试听', stop: '停止', play: '播放',
    sample: 'Hi，我是你的 Skydive 语音助手。', alert: '任务已完成。', preview: '试听通知', use: '用作通知', used: '通知语音已保存。',
    mock: '离线提示音', cost: 'AI 语音 · 按 API 计费', init: '无法启动本地服务。',
    connecting: '正在连接…', generating: '正在生成语音…', playing: '正在播放…',
    invalid: '请输入不含空格的 API 密钥。', keychain: '无法访问钥匙串，请检查权限后重试。',
    auth: '请检查 OpenAI API 密钥。', permission: '请检查模型权限。', quota: '请检查 API 余额。',
    rate: '请求过于频繁，请稍后重试。', network: '连接失败，请检查网络。',
    capability: '需要支持 WebRTC 和音频录制。', audio: '无法播放这段音频。',
    failure: '无法生成通知语音。', cache: '无法保存这段录音。', offline: '本地通知暂不可用。'
  },
  ja: {
    connect:'接続', disconnect:'切断', off:'CLI 読み上げオフ', on:'CLI 接続済み', standby:'CLI 待機中 · 次回に再接続',
    preference:'声の設定を保存できません。',
    language: '言語', intro: 'Skydive のタスク完了を音声でお知らせします。',
    key: 'OpenAI API キー', placeholder: 'API キーを入力', stored: 'キーチェーンに保存済み', session: 'このセッションのみ保存済み',
    save: '保存', clear: '削除', voice: '声', test: '試聴', stop: '停止', play: '再生',
    sample: 'こんにちは、Skydive の音声アシスタントです。', alert: 'タスクが完了しました。', preview: '通知音を試聴', use: '通知音に設定', used: '通知音を保存しました。',
    mock: 'オフラインのテスト音', cost: 'AI 音声 · API 利用料がかかります', init: 'ローカルサービスを開始できません。',
    connecting: '接続中…', generating: '音声を生成中…', playing: '再生中…',
    invalid: '空白を含まない API キーを入力してください。', keychain: 'キーチェーンのアクセス権を確認してください。',
    auth: 'OpenAI API キーを確認してください。', permission: 'モデルの利用権限を確認してください。', quota: 'API の残高を確認してください。',
    rate: 'しばらく待ってからお試しください。', network: 'ネットワーク接続を確認してください。',
    capability: 'WebRTC と録音機能が必要です。', audio: '音声を再生できません。',
    failure: '音声を生成できません。', cache: '録音を保存できません。', offline: 'ローカル通知を利用できません。'
  },
  ko: {
    connect:'연결', disconnect:'연결 해제', off:'CLI 음성 꺼짐', on:'CLI 연결됨', standby:'CLI 대기 중 · 다음 요청 시 연결',
    preference:'목소리 설정을 저장할 수 없습니다.',
    language: '언어', intro: 'Skydive 작업이 끝나면 음성으로 알려 드립니다.',
    key: 'OpenAI API 키', placeholder: 'API 키 입력', stored: '키체인에 저장됨', session: '이 세션에만 저장됨',
    save: '저장', clear: '삭제', voice: '목소리', test: '미리 듣기', stop: '중지', play: '재생',
    sample: '안녕하세요, Skydive 음성 도우미입니다.', alert: '작업이 완료되었습니다.', preview: '알림음 듣기', use: '알림음으로 설정', used: '알림음을 저장했습니다.',
    mock: '오프라인 테스트음', cost: 'AI 음성 · API 요금 부과', init: '로컬 서비스를 시작할 수 없습니다.',
    connecting: '연결 중…', generating: '음성 생성 중…', playing: '재생 중…',
    invalid: '공백 없이 API 키를 입력하세요.', keychain: '키체인 접근 권한을 확인하세요.',
    auth: 'OpenAI API 키를 확인하세요.', permission: '모델 접근 권한을 확인하세요.', quota: 'API 잔액을 확인하세요.',
    rate: '잠시 후 다시 시도하세요.', network: '네트워크 연결을 확인하세요.',
    capability: 'WebRTC 및 오디오 녹음 기능이 필요합니다.', audio: '오디오를 재생할 수 없습니다.',
    failure: '알림음을 생성할 수 없습니다.', cache: '녹음을 저장할 수 없습니다.', offline: '로컬 알림을 사용할 수 없습니다.'
  }
};

export function messageFor(code, language = 'en') {
  const t = messages[language] || messages.en;
  return ({key:t.invalid, keychain:t.keychain, '401':t.auth, '403':t.permission, '404':t.permission,
    '429':t.rate, insufficient_quota:t.quota, network:t.network, timeout:t.network,
    capability:t.capability, audio:t.audio, cache:t.cache, offline:t.offline, preference:t.preference})[code] || t.failure;
}
