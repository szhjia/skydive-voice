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
    connect:'Connect', disconnect:'Disconnect',
    off:'Codex voice disconnected', opening:'Connecting Codex voice…', on:'Codex voice connected', standby:'Codex voice on standby',
    connectionHint:'Voice connection only. Codex reads AGENTS.md separately.',
    preference:'Could not save the voice.', storage:'Allow site storage to save your key.',
    language: 'Language',
    key: 'OpenAI API key', stored: 'Saved in Keychain', session: 'Saved for this session',
    save: 'Save', clear: 'Remove', voice: 'Voice', test: 'Test voice', stop: 'Stop', play: 'Play',
    sample: 'Hi, I’m your Skydive voice assistant.',
    mock: 'Demo', mockHint: 'Test tone only', init: 'Unable to start the local service.',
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
    connect:'连接', disconnect:'断开',
    off:'Codex 语音未连接', opening:'Codex 语音连接中…', on:'Codex 语音已连接', standby:'Codex 语音待命中',
    connectionHint:'仅表示语音连接状态。Codex 会单独读取 AGENTS.md。',
    preference:'声音设置保存失败。', storage:'请允许此网站使用本地存储后再保存密钥。',
    language: '语言',
    key: 'OpenAI API 密钥', stored: '已存入钥匙串', session: '已保存，仅本次有效',
    save: '保存', clear: '移除', voice: '声音', test: '试听', stop: '停止', play: '播放',
    sample: 'Hi，我是你的 Skydive 语音助手。',
    mock: '模拟', mockHint: '仅播放测试音', init: '无法启动本地服务。',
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
    connect:'接続', disconnect:'切断',
    off:'Codex 音声未接続', opening:'Codex 音声接続中…', on:'Codex 音声接続済み', standby:'Codex 音声待機中',
    connectionHint:'音声の接続状態です。Codex は AGENTS.md を別途読み込みます。',
    preference:'声の設定を保存できません。', storage:'キーを保存するにはサイトのストレージを許可してください。',
    language: '言語',
    key: 'OpenAI API キー', stored: 'キーチェーンに保存済み', session: 'このセッションのみ保存済み',
    save: '保存', clear: '削除', voice: '声', test: '試聴', stop: '停止', play: '再生',
    sample: 'こんにちは、Skydive の音声アシスタントです。',
    mock: 'デモ', mockHint: 'テスト音のみ', init: 'ローカルサービスを開始できません。',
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
    connect:'연결', disconnect:'연결 해제',
    off:'Codex 음성 연결 안 됨', opening:'Codex 음성 연결 중…', on:'Codex 음성 연결됨', standby:'Codex 음성 대기 중',
    connectionHint:'음성 연결 상태만 표시합니다. Codex는 AGENTS.md를 별도로 읽습니다.',
    preference:'목소리 설정을 저장할 수 없습니다.', storage:'키를 저장하려면 사이트 저장소를 허용하세요.',
    language: '언어',
    key: 'OpenAI API 키', stored: '키체인에 저장됨', session: '이 세션에만 저장됨',
    save: '저장', clear: '삭제', voice: '목소리', test: '미리 듣기', stop: '중지', play: '재생',
    sample: '안녕하세요, Skydive 음성 도우미입니다.',
    mock: '데모', mockHint: '테스트음만 재생', init: '로컬 서비스를 시작할 수 없습니다.',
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

// Copy only localized setup instructions. Codex composes the actual summary later.
const cli = '/Applications/Skydive Voice.app/Contents/Resources/voice/skydive-voice';
const codex = {
  en: {
    configure:'Set up Codex', close:'Close', copyPrompt:'Copy prompt',
    copied:'Prompt copied. Paste it into Codex in your project.',
    manual:'Select the prompt and press ⌘C to copy it.',
    guide:'Review the AGENTS.md rule for questions that need your reply and task results. Replace any older Voice rule. Start a new local chat and keep the Mac app connected.',
    privacy:'Each spoken reminder or summary sends text to OpenAI and may incur charges. Reconnecting may send the API key to OpenAI.',
    setup:'Draft one Skydive Voice section for this project’s AGENTS.md. Show how to replace the old section or remove it manually. Preserve unrelated instructions. During setup, do not edit files, run commands, inspect credentials, change global settings or send tests.',
    timing:'Only the main agent may speak on future authorized tasks. Respect the total call limit. Skip setup, chat, progress, optional follow-ups, tool approvals, offline tasks and requests for silence.',
    question:'Only when work requires a decision or missing detail, briefly say what needs my reply just before asking in chat or requesting structured input. Keep options in chat. Group related questions into one reminder. Never repeat while waiting, after an answer or as a result for the same pause. Punctuation and inactivity are not triggers.',
    summary:'Use one natural sentence under 15 seconds in the user’s language. For results, summarize the actual outcome, verified test counts or a blocker. Never claim unverified success. Omit secrets, personal data, paths, code, logs, private details and verbatim conversation. Skip unsafe summaries.',
    invoke:'Before each announcement, check status with the Mac executable below. Skip unless speech is enabled. For a reminder use speak --question if question_dedup is true, otherwise speak. For results use speak once just before the final reply. Pass one literal text argument, never shell code. If unavailable, busy, denied, suppressed or unsuccessful, continue without retrying or switching commands.',
    requires:'I will save my own key in the installed app, click Connect and initiate the first live task myself. Disconnect stops speech. Explain that AGENTS.md instructions are best effort.'
  },
  zh: {
    configure:'配置 Codex', close:'关闭', copyPrompt:'复制提示词',
    copied:'已复制，请粘贴到目标项目的 Codex 对话中', manual:'请选择提示词并按 ⌘C 复制。',
    guide:'粘贴到 Codex，审核待答提醒和结果播报规则，替换 AGENTS.md 中的旧版规则。新建本地对话，保持 Mac 安装版已连接。',
    privacy:'每次播报待答提醒或结果摘要都会向 OpenAI 发送文本，可能产生费用。重连时可能向 OpenAI 发送 API 密钥。',
    setup:'请为当前项目的 AGENTS.md 拟一段 Skydive Voice 规则，说明如何手动替换旧段落或移除，保留其他指令，不重复添加。配置期间不要改文件、执行命令、读取凭据、改全局设置或发送测试请求。',
    timing:'后续任务仅由主助手按授权范围播报，遵守总调用次数限制。配置、闲聊、普通进度、可选追问、工具审批、离线任务和用户要求静音时跳过。',
    question:'仅在必须由我决定或补充信息才能继续时，在发出文字提问或提交结构化提问前，简短提醒需要我决定什么。选项留在对话中。同一批问题只提醒一次，等待期间、收到回答后不重复，也不把这次暂停当作任务完成。不能凭问号或静默时间触发。',
    summary:'用用户的语言播报一句自然的话，控制在 15 秒内。结果播报概括实际结果、经核实的测试数量或阻碍。未经验证不能说成功。排除密钥、个人信息、路径、代码、日志、私密细节和对话原文。无法安全概括就跳过。',
    invoke:'每次播报前用下方 Mac 程序检查 status，只有 speech 为 enabled 才播报。待答提醒在 question_dedup 为 true 时用 speak --question，否则用 speak。任务结果只在最终回复前用一次 speak。将文本作为单个纯文本参数传入，禁止当作 shell 代码执行。不可用、忙碌、被拒绝、被去重或失败时继续，不重试，不换命令补发。',
    requires:'我会在安装版中自行保存密钥、点「连接」，并亲自发起首次真实任务。「断开」可停用播报。请说明 AGENTS.md 无法保证每次触发。'
  },
  ja: {
    configure:'Codex を設定', close:'閉じる', copyPrompt:'プロンプトをコピー',
    copied:'コピーしました。対象プロジェクトの Codex に貼り付けてください。', manual:'プロンプトを選択して ⌘C を押してください。',
    guide:'Codex に貼り付け、回答が必要な質問と結果の通知ルールを確認し、AGENTS.md の旧ルールを置き換えます。新しいローカルチャットを開き、Mac 版を接続しておきます。',
    privacy:'質問の通知や結果の要約を読み上げるたびに OpenAI にテキストを送信し、料金が発生する場合があります。再接続時には API キーが OpenAI に送信される場合があります。',
    setup:'このプロジェクトの AGENTS.md 用に Skydive Voice のルール案を一つ作り、古い節を手動で置き換える方法と削除手順を示してください。他の指示は残してください。設定中はファイル編集、コマンド実行、認証情報の参照、グローバル設定変更、テスト送信をしないでください。',
    timing:'今後の作業では許可範囲と合計呼び出し回数を守り、メインのアシスタントだけが通知します。設定、雑談、途中経過、任意の追加質問、ツールの承認、オフライン作業、消音指定時は省略します。',
    question:'判断や補足情報がなければ進めない場合だけ、チャットや質問フォームで尋ねる直前に、何に回答が必要かを短く伝えます。選択肢はチャットに残します。関連する質問はまとめて一度だけ通知し、待機中や回答後に繰り返さず、同じ中断を完了として通知しません。疑問符や無操作時間で判定しません。',
    summary:'ユーザーの言語で 15 秒未満の自然な一文にします。結果の通知には実際の結果、確認済みのテスト件数や障害を含めます。未確認の成功、秘密、個人情報、パス、コード、ログ、非公開情報、会話の原文は含めません。安全に要約できなければ省略します。',
    invoke:'毎回、下記の Mac 用プログラムで status を確認し、speech が enabled の場合だけ通知します。質問は question_dedup が true なら speak --question、それ以外は speak を使います。結果は最終回答の直前に一度だけ speak を使います。テキストは単一の文字列引数とし、シェルコードとして評価しません。利用不可、処理中、拒否、重複、失敗の場合は別のコマンドも含め再試行しません。',
    requires:'インストールしたアプリに私がキーを保存し、「接続」を押して初回の実作業を開始します。「切断」で停止できます。AGENTS.md では毎回の実行を保証できない点も説明してください。'
  },
  ko: {
    configure:'Codex 설정', close:'닫기', copyPrompt:'프롬프트 복사',
    copied:'복사했습니다. 대상 프로젝트의 Codex에 붙여넣으세요.', manual:'프롬프트를 선택하고 ⌘C를 누르세요.',
    guide:'Codex에 붙여넣고 답변이 필요한 질문과 결과 알림 규칙을 검토한 뒤 AGENTS.md의 기존 규칙을 교체하세요. 새 로컬 대화를 열고 Mac 앱을 연결해 두세요.',
    privacy:'질문 알림이나 결과 요약을 읽을 때마다 OpenAI에 텍스트를 전송하며 요금이 발생할 수 있습니다. 재연결 시 API 키가 OpenAI로 전송될 수 있습니다.',
    setup:'이 프로젝트의 AGENTS.md에 사용할 Skydive Voice 규칙을 한 번만 작성하고 기존 섹션을 직접 교체하거나 제거하는 방법을 알려주세요. 다른 지침은 유지하세요. 설정 중에는 파일 편집, 명령 실행, 인증 정보 조회, 전역 설정 변경, 테스트 전송을 하지 마세요.',
    timing:'이후에는 사용자가 허용한 범위와 총 호출 횟수를 지키며 주 에이전트만 알립니다. 설정, 일상 대화, 일반 진행 상황, 선택적 추가 질문, 도구 승인, 오프라인 작업, 음소거 요청은 건너뜁니다.',
    question:'결정이나 추가 정보가 있어야 진행할 수 있을 때만 채팅이나 질문 양식으로 묻기 직전에 무엇에 답해야 하는지 짧게 알립니다. 선택지는 대화에 남겨 둡니다. 관련 질문은 묶어서 한 번만 알리고 대기 중이나 답변 후에 반복하지 않으며 같은 중단을 완료로 알리지 않습니다. 물음표나 대기 시간으로 판단하지 않습니다.',
    summary:'사용자의 언어로 15초 미만의 자연스러운 한 문장으로 말하세요. 결과 알림에는 실제 결과, 확인된 테스트 수 또는 장애 요인을 담으세요. 검증되지 않은 성공, 비밀, 개인 정보, 경로, 코드, 로그, 비공개 세부 정보와 대화 원문은 제외하세요. 안전하게 요약할 수 없다면 생략하세요.',
    invoke:'매번 아래 Mac 프로그램으로 status를 확인하고 speech가 enabled일 때만 알립니다. 질문은 question_dedup이 true이면 speak --question을, 아니면 speak를 씁니다. 결과는 최종 답변 직전에 speak로 한 번만 알립니다. 텍스트는 단일 문자열 인수로 전달하고 셸 코드로 실행하지 마세요. 사용 불가, 작업 중, 거부, 중복 또는 실패 시 다른 명령을 포함해 재시도하지 마세요.',
    requires:'설치된 앱에 제가 직접 키를 저장하고 연결을 누른 뒤 첫 실제 작업을 시작합니다. 연결 해제로 중지할 수 있습니다. AGENTS.md가 매번 실행을 보장하지 않는다는 점도 알려주세요.'
  }
};

export function codexSetup(language) {
  const text = Object.hasOwn(codex, language) ? codex[language] : codex.en;
  const promptText = [text.setup, text.timing, text.question, text.summary, text.invoke, cli, text.requires, text.privacy].join('\n\n');
  return {...text, promptText};
}
