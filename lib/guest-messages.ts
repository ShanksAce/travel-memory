export const guestMessages = {
    '此瀏覽器有 {count} 筆訪客紀錄。': [
        '此浏览器中有 {count} 条访客记录。', { one: 'This browser has {count} guest record.', other: 'This browser has {count} guest records.' },
        'このブラウザにゲストの記録が{count}件あります。', '이 브라우저에 게스트 기록이 {count}개 있어요.',
    ],
    '已匯入 {count} 筆訪客紀錄。': [
        '已导入 {count} 条访客记录。', { one: 'Imported {count} guest record.', other: 'Imported {count} guest records.' },
        'ゲストの記録を{count}件取り込みました。', '게스트 기록 {count}개를 가져왔어요.',
    ],
    '「{title}」的帳號版本已變更或無法核對。要保留原有內容，並將訪客紀錄另存為副本嗎？取消後可稍後重試。': [
        '账号中的「{title}」有变动或无法核对。是否保留原有内容，将访客记录另存为副本？取消后可以稍后重试。',
        'We couldn’t match “{title}” with the version in your account. Keep the original and import the guest record as a separate copy? You can cancel and try again later.',
        'アカウントの「{title}」に変更があるか、内容を確認できません。元の記録を残し、ゲストの記録をコピーとして保存しますか？ キャンセルして後で再試行できます。',
        '계정의 ‘{title}’에 변경 사항이 있거나 내용을 확인할 수 없어요. 기존 기록을 유지하고 게스트 기록을 복사본으로 저장할까요? 취소하고 나중에 다시 시도해도 돼요.',
    ],
    '「{title}」的帳號版本已變更或無法核對。要保留原有內容，並將訪客旅行另存為副本嗎？取消後可稍後重試。': [
        '账号中的「{title}」有变动或无法核对。是否保留原有内容，将访客旅行另存为副本？取消后可以稍后重试。',
        'We couldn’t match “{title}” with the version in your account. Keep the original and import the guest trip as a separate copy? You can cancel and try again later.',
        'アカウントの「{title}」に変更があるか、内容を確認できません。元の記録を残し、ゲストの旅を別の旅として保存しますか？ キャンセルして後で再試行できます。',
        '계정의 ‘{title}’에 변경 사항이 있거나 내용을 확인할 수 없어요. 기존 기록을 유지하고 게스트 여행을 복사본으로 저장할까요? 취소하고 나중에 다시 시도해도 돼요.',
    ],
    '訪客紀錄已在其他分頁更新，請重新載入再試。': [
        '访客记录已在其他标签页更新，请刷新后再试。', 'Your guest journal changed in another tab. Reload and try again.',
        '別のタブでゲストの記録が更新されました。再読み込みしてお試しください。', '다른 탭에서 게스트 기록이 변경됐어요. 새로고침한 뒤 다시 시도해 주세요.',
    ],
    '帳號資料已變更，訪客紀錄仍保留，請重新匯入。': [
        '账号内容有变动，访客记录仍然保留，请重新导入。', 'Your account data changed. Your guest entries are safe. Please try importing again.',
        'アカウントの内容が変更されました。ゲストの記録は残っています。もう一度取り込んでください。', '계정의 내용이 변경됐어요. 게스트 기록은 그대로 있으니 다시 가져와 주세요.',
    ],
    '無法確認帳號是否已收到所有紀錄，訪客資料仍保留，請稍後重試。': [
        '无法确认全部记录是否已导入账号。访客数据已保留，请稍后重试。', 'We couldn’t verify the full import. Your guest records are safe. Try again later.',
        'すべての記録を取り込めたか確認できませんでした。ゲストの記録は残っています。後でもう一度お試しください。', '모든 기록이 계정으로 옮겨졌는지 확인할 수 없어요. 게스트 기록은 그대로 있으니 나중에 다시 시도해 주세요.',
    ],
    '匯入已暫停，訪客紀錄仍保留在此瀏覽器。': [
        '导入已暂停，访客记录仍保存在此浏览器中。', 'Import paused. Your guest records are still in this browser.',
        '取り込みを一時停止しました。ゲストの記録はこのブラウザに残っています。', '가져오기를 잠시 멈췄어요. 게스트 기록은 이 브라우저에 남아 있어요.',
    ],
} as const;
