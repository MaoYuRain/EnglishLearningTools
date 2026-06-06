/**
 * Questionnaire — 英语学习画像问卷
 *
 * 流程：Step1(身份) → Step2(目标+兴趣) → Step3(英文内容+自由补充) → Summary → 决策(AI/直接映射)
 *       → 进度条（AI分析时）→ 画像结果弹窗（可编辑）→ 确认保存
 */

(function () {
  'use strict';

  // ===== State =====
  let currentStep = 1;
  const TOTAL_STEPS = 4;

  // ===== DOM refs =====
  const $ = (id) => document.getElementById(id);

  // ===== Label maps =====
  const LABELS = {
    q2a: { middle: '初中', high: '高中', college: '大学', graduate: '研究生及以上' },
    q3: { daily: '日常交流 / 生活英语', exam: '考试准备', work: '职场沟通', academic: '学术英语', general: '综合提升' },
    q4: { sports: '运动', gaming: '游戏', reading: '阅读', movies: '影视', music: '音乐', travel: '旅行 / 户外', cooking: '烹饪 / 美食', none: '不太有固定爱好' },
    q5: { tech: '技术文档 / 编程', finance: '财经 / 商业新闻', social: '社交媒体', entertainment: '影视 / 游戏', academic: '学术论文 / 教材', reading: '小说 / 博客', rarely: '很少接触英文内容' },
  };

  // ===== Industry label helper =====
  function industryLabel(v) {
    if (v.startsWith('other:')) return v.replace('other:', '');
    const map = { tech: '科技', finance: '金融', consulting: '咨询', medical: '医疗', education: '教育', manufacturing: '制造业', media: '传媒', legal: '法律', government: '政府/非营利' };
    return map[v] || v;
  }

  // ===== Collect answers from DOM =====
  function collectAnswers() {
    const q1Checks = document.querySelectorAll('#q1 input[type="checkbox"]:checked');
    const q1Values = Array.from(q1Checks).map(c => c.value);
    const q2a = document.querySelector('input[name="q2a"]:checked');
    const q2bChecks = document.querySelectorAll('#q2b input[type="checkbox"]:checked');
    const q2bValues = Array.from(q2bChecks).map(c => c.value);
    const q2bOther = ($('q2bOther')?.value || '').trim();
    const q3Checks = document.querySelectorAll('#q3 input[type="checkbox"]:checked');
    const q4Checks = document.querySelectorAll('#q4 input[type="checkbox"]:checked');
    const q5Checks = document.querySelectorAll('#q5 input[type="checkbox"]:checked');

    return {
      q1: q1Values.length > 0 ? q1Values : ['skip'],
      q2a: q2a ? q2a.value : '',
      q2b: q2bValues.includes('other') && q2bOther ? ['other:' + q2bOther] : q2bValues,
      q2bOther: q2bOther,
      q3: Array.from(q3Checks).map(c => c.value),
      q4: Array.from(q4Checks).map(c => c.value),
      q5: Array.from(q5Checks).map(c => c.value),
      q6: ($('q6')?.value || '').trim(),
    };
  }

  // ===== Restore previously saved answers into DOM =====
  function restoreAnswers(answers) {
    if (!answers) return;

    // Q1 checkboxes
    document.querySelectorAll('#q1 input[type="checkbox"]').forEach(cb => {
      cb.checked = answers.q1 && answers.q1.includes(cb.value);
    });
    // Trigger branch visibility
    const hasStudent = answers.q1 && answers.q1.includes('student');
    const hasProfessional = answers.q1 && answers.q1.includes('professional');
    if (hasStudent) $('q2aBlock').classList.remove('hidden');
    if (hasProfessional) $('q2bBlock').classList.remove('hidden');

    // Q2a radio
    if (answers.q2a) {
      const el = document.querySelector('input[name="q2a"][value="' + answers.q2a + '"]');
      if (el) el.checked = true;
    }

    // Q2b checkboxes
    document.querySelectorAll('#q2b input[type="checkbox"]').forEach(cb => {
      cb.checked = answers.q2b && answers.q2b.includes(cb.value);
    });
    if (answers.q2bOther) {
      const otherInput = $('q2bOther');
      if (otherInput) otherInput.value = answers.q2bOther;
    }

    // Q3-Q5 checkboxes
    const restoreChecks = (id, values) => {
      document.querySelectorAll('#' + id + ' input[type="checkbox"]').forEach(cb => {
        cb.checked = values && values.includes(cb.value);
      });
    };
    restoreChecks('q3', answers.q3);
    restoreChecks('q4', answers.q4);
    restoreChecks('q5', answers.q5);

    // Q6 textarea
    if (answers.q6) {
      const q6 = $('q6');
      if (q6) q6.value = answers.q6;
    }
  }

  // ===== Build profile text for storage =====
  function buildProfileText(result) {
    return [
      '- 身份：' + (result.profile?.user_identity || '英语学习者'),
      result.profile?.user_goal ? '- 目标：' + result.profile.user_goal : '',
      result.profile?.user_preferences ? '- 偏好：' + result.profile.user_preferences : '',
    ].filter(Boolean).join('\n');
  }

  // ===== Direct mapping =====
  function directMapping(answers) {
    let scene_type = 'base';
    let user_identity = '英语学习者';
    let user_goal = '提高日常英语能力';
    let user_preferences = '';

    const isStudent = answers.q1.includes('student');
    const isProfessional = answers.q1.includes('professional');

    const stageMap = { middle: '初中生', high: '高中生', college: '大学生', graduate: '研究生' };
    const industries = (answers.q2b || []).map(industryLabel).filter(Boolean);

    if (isStudent && isProfessional) {
      scene_type = 'combined';
      const parts = [];
      if (answers.q2a && stageMap[answers.q2a]) parts.push(stageMap[answers.q2a]);
      if (industries.length) parts.push(industries.join('、'));
      parts.push('从业者');
      user_identity = parts.join('');
      user_goal = '提升英语能力，兼顾学业与职场';
    } else if (isStudent) {
      scene_type = 'student';
      user_identity = answers.q2a && stageMap[answers.q2a] ? stageMap[answers.q2a] : '学生';
      user_goal = '提高英语水平，应对学业需求';
    } else if (isProfessional) {
      scene_type = 'professional';
      const parts = industries.length ? [industries.join('、'), '从业者'] : ['职场人士'];
      user_identity = parts.join('');
      user_goal = '提升职场英语能力';
    } else {
      scene_type = 'base';
      user_identity = '英语学习者';
      user_goal = '提高日常英语能力';
    }

    const hobbies = (answers.q4 || []).map(v => LABELS.q4[v]).filter(Boolean);
    const content = (answers.q5 || []).map(v => LABELS.q5[v]).filter(Boolean);
    const prefParts = [];
    if (hobbies.length) prefParts.push('兴趣：' + hobbies.join('、'));
    if (content.length) prefParts.push('英文接触：' + content.join('、'));

    const defaults = { base: '从日常场景入手，简单高效', student: '系统化学习，结合课堂内容', professional: '实用导向，高效学习', combined: '结合学习和工作场景，高效实用' };
    user_preferences = prefParts.length ? prefParts.join('；') : (defaults[scene_type] || defaults.base);

    return { scene_type, profile: { user_identity, user_goal, user_preferences } };
  }

  function needsAiAnalysis(answers) {
    return answers.q3.length > 0 || answers.q4.length > 0 || answers.q5.length > 0 || answers.q6.length > 0;
  }

  function sceneLabel(t) {
    return { base: '基础版', student: '学生版', professional: '职场人士', combined: '学生 + 职场人士' }[t] || '基础版';
  }

  // ===== Step navigation =====
  function showStep(step) {
    document.querySelectorAll('.step').forEach(el => el.classList.remove('active'));
    const stepEl = $('step' + step);
    if (stepEl) stepEl.classList.add('active');

    currentStep = step;
    const progress = ((step - 1) / (TOTAL_STEPS - 1)) * 100;
    $('progressFill').style.width = progress + '%';
    $('stepIndicator').textContent = step <= 3 ? '步骤 ' + step + ' / 3' : '确认信息';

    $('btnBack').style.visibility = step > 1 ? 'visible' : 'hidden';
    $('btnSkip').classList.toggle('hidden', step >= 4);
    $('btnNext').classList.toggle('hidden', step >= 4);
    $('btnConfirm').classList.toggle('hidden', step < 4);

    if (step === 4) updateSummary();
  }

  function goNext() {
    if (currentStep === 1) {
      const checked = Array.from(document.querySelectorAll('#q1 input[type="checkbox"]:checked')).map(c => c.value);
      const hasStudent = checked.includes('student');
      const hasProfessional = checked.includes('professional');
      $('q2aBlock').classList.toggle('hidden', !hasStudent);
      $('q2bBlock').classList.toggle('hidden', !hasProfessional);
      if (hasStudent && !document.querySelector('input[name="q2a"]:checked')) return;
    }
    if (currentStep < 4) showStep(currentStep + 1);
  }

  function goBack() {
    if (currentStep > 1) {
      showStep(currentStep - 1);
      if (currentStep === 1) {
        const checked = Array.from(document.querySelectorAll('#q1 input[type="checkbox"]:checked')).map(c => c.value);
        $('q2aBlock').classList.toggle('hidden', !checked.includes('student'));
        $('q2bBlock').classList.toggle('hidden', !checked.includes('professional'));
      }
    }
  }

  function goSkip() {
    if (currentStep < 3) showStep(currentStep + 1);
    else if (currentStep === 3) showStep(4);
  }

  function updateSummary() {
    const answers = collectAnswers();
    const isStudent = answers.q1.includes('student');
    const isProfessional = answers.q1.includes('professional');

    const idParts = [];
    if (isStudent) idParts.push('学生');
    if (isProfessional) idParts.push('职场人士');
    if (answers.q1.includes('other') && !isStudent && !isProfessional) idParts.push('自由学习者');
    $('summaryIdentity').textContent = idParts.length ? idParts.join(' + ') : '未指定';

    const detailParts = [];
    if (isStudent && answers.q2a) detailParts.push(LABELS.q2a[answers.q2a]);
    if (isProfessional) {
      const inds = answers.q2b.map(industryLabel).filter(Boolean);
      if (inds.length) detailParts.push('行业：' + inds.join('、'));
    }
    $('summaryDetail').textContent = detailParts.length ? detailParts.join(' | ') : '—';
    $('summaryGoals').textContent = answers.q3.map(v => LABELS.q3[v]).filter(Boolean).join('、') || '未指定';
    $('summaryHobbies').textContent = answers.q4.map(v => LABELS.q4[v]).filter(Boolean).join('、') || '未指定';
    $('summaryContent').textContent = answers.q5.map(v => LABELS.q5[v]).filter(Boolean).join('、') || '未指定';
    $('summaryFree').textContent = answers.q6 || '未填写';
  }

  // ===== Analysis progress bar (simulated) =====
  function showAnalysisProgress() {
    const overlay = document.createElement('div');
    overlay.id = 'analysisProgress';
    overlay.className = 'analysis-progress-overlay active';
    overlay.innerHTML =
      '<div class="analysis-progress-box">' +
        '<h3 class="analysis-progress-title">正在分析你的画像</h3>' +
        '<div class="analysis-progress-bar-wrap"><div class="analysis-progress-fill" id="apFill"></div></div>' +
        '<div class="analysis-progress-text" id="apText">准备分析...</div>' +
      '</div>';
    document.body.appendChild(overlay);
    return overlay;
  }

  function updateAnalysisProgress(el, pct, text) {
    const fill = el.querySelector('#apFill') || el.querySelector('.analysis-progress-fill');
    const txt = el.querySelector('#apText') || el.querySelector('.analysis-progress-text');
    if (fill) fill.style.width = pct + '%';
    if (txt) txt.textContent = text;
  }

  function removeAnalysisProgress(el) {
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function runSimulatedProgress(onComplete) {
    const el = showAnalysisProgress();
    const steps = [
      { pct: 10, text: '读取问卷信息...', delay: 300 },
      { pct: 25, text: '分析身份与场景...', delay: 500 },
      { pct: 45, text: '识别学习目标...', delay: 600 },
      { pct: 60, text: '匹配兴趣与生活场景...', delay: 500 },
      { pct: 75, text: '生成个性化画像...', delay: 700 },
      { pct: 90, text: '优化画像描述...', delay: 400 },
    ];

    let i = 0;
    function nextStep() {
      if (i < steps.length) {
        const s = steps[i++];
        updateAnalysisProgress(el, s.pct, s.text);
        setTimeout(nextStep, s.delay);
      } else {
        // Progress bar done, call the actual work
        onComplete(() => {
          updateAnalysisProgress(el, 100, '分析完成');
          setTimeout(() => removeAnalysisProgress(el), 300);
        });
      }
    }
    nextStep();
    return el;
  }

  // ===== Profile result modal =====
  function showProfileModal(result, onConfirm) {
    const sceneNames = { base: '基础版', student: '学生版', professional: '职场人士' };
    const sceneName = sceneNames[result.scene_type] || result.scene_type;

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';

    const modal = document.createElement('div');
    modal.className = 'profile-modal';
    modal.innerHTML =
      '<h2 class="modal-title">你的英语学习画像</h2>' +
      '<div class="modal-scene">场景：<strong>' + sceneName + '</strong></div>' +
      '<div class="modal-fields">' +
        '<div class="modal-field">' +
          '<label class="modal-field-label">身份</label>' +
          '<textarea class="modal-input" id="modalIdentity" rows="1">' + escHtml(result.profile.user_identity) + '</textarea>' +
        '</div>' +
        '<div class="modal-field">' +
          '<label class="modal-field-label">目标</label>' +
          '<textarea class="modal-input" id="modalGoal" rows="2">' + escHtml(result.profile.user_goal) + '</textarea>' +
        '</div>' +
        '<div class="modal-field">' +
          '<label class="modal-field-label">偏好</label>' +
          '<textarea class="modal-input" id="modalPrefs" rows="2">' + escHtml(result.profile.user_preferences) + '</textarea>' +
        '</div>' +
      '</div>' +
      '<p class="modal-hint">你可以直接编辑上面的字段，然后点击确认。</p>' +
      '<div class="modal-actions">' +
        '<button class="btn btn-secondary" id="modalCancel">取消</button>' +
        '<button class="btn btn-primary" id="modalConfirm">确认并保存</button>' +
      '</div>';

    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);

    // Auto-focus the identity field
    setTimeout(() => $('modalIdentity')?.focus(), 100);

    // Confirm handler
    $('modalConfirm').addEventListener('click', function () {
      const edited = {
        scene_type: result.scene_type,
        profile: {
          user_identity: $('modalIdentity')?.value.trim() || result.profile.user_identity,
          user_goal: $('modalGoal')?.value.trim() || result.profile.user_goal,
          user_preferences: $('modalPrefs')?.value.trim() || result.profile.user_preferences,
        },
      };
      document.body.removeChild(backdrop);
      onConfirm(edited);
    });

    $('modalCancel').addEventListener('click', function () {
      document.body.removeChild(backdrop);
    });

    // Click backdrop to close
    backdrop.addEventListener('click', function (e) {
      if (e.target === backdrop) {
        document.body.removeChild(backdrop);
      }
    });
  }

  function escHtml(s) {
    if (!s) return '';
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ===== Build analysis input =====
  function buildAnalysisInput(answers) {
    const parts = [];
    const isStudent = answers.q1.includes('student');
    const isProfessional = answers.q1.includes('professional');
    const idLabels = [];
    if (isStudent) idLabels.push('学生');
    if (isProfessional) idLabels.push('职场人士');
    if (answers.q1.includes('other')) idLabels.push('其他');
    parts.push('Q1: ' + (idLabels.length > 0 ? idLabels.join(' + ') : '未回答'));
    if (isStudent && answers.q2a) parts.push('Q2a: ' + (LABELS.q2a[answers.q2a] || ''));
    if (isProfessional) {
      const inds = answers.q2b.map(industryLabel).filter(Boolean);
      if (inds.length) parts.push('Q2b: ' + inds.join(', '));
    }
    if (answers.q3.length) parts.push('Q3: ' + answers.q3.map(v => LABELS.q3[v]).join(', '));
    if (answers.q4.length) parts.push('Q4: ' + answers.q4.map(v => LABELS.q4[v]).join(', '));
    if (answers.q5.length) parts.push('Q5: ' + answers.q5.map(v => LABELS.q5[v]).join(', '));
    if (answers.q6) parts.push('Q6: ' + answers.q6);
    return parts.join('\n');
  }

  // ===== Confirm and save =====
  async function confirmAndSave() {
    const answers = collectAnswers();
    const statusEl = $('saveStatus');

    try {
      let result;

      if (needsAiAnalysis(answers)) {
        // Simulated progress bar runs while AI is called
        await new Promise((resolve) => {
          runSimulatedProgress(async (done) => {
            try {
              const inputText = buildAnalysisInput(answers);
              result = await ELT_API.callProfileAnalysis(inputText);
            } catch (err) {
              result = null;
            }
            done();
            resolve();
          });
        });

        if (!result) {
          // If AI call failed, fall back to direct mapping
          statusEl.textContent = '⚠️ AI 分析失败，使用基础映射';
          statusEl.className = 'status error';
          result = directMapping(answers);
        }
      } else {
        // No AI needed — slight delay so progress bar shows
        await new Promise((resolve) => {
          runSimulatedProgress((done) => {
            result = directMapping(answers);
            done();
            resolve();
          });
        });
      }

      // Show profile modal for user review
      showProfileModal(result, async (confirmed) => {
        const profileText = buildProfileText(confirmed);
        await chrome.storage.sync.set({
          userScene: confirmed.scene_type,
          userProfile: profileText,
          questionnaireAnswers: answers,
          onboardingComplete: true,
        });

        statusEl.textContent = '✅ 画像已保存！即将返回设置页...';
        statusEl.className = 'status success';

        setTimeout(() => {
          window.location.href = chrome.runtime.getURL('options/options.html');
        }, 1500);
      });

    } catch (err) {
      statusEl.textContent = '❌ 保存失败: ' + (err.message || '未知错误');
      statusEl.className = 'status error';
      console.error('Questionnaire save error:', err);
    }
  }

  // ===== Q1 change handler =====
  function initQ1Listener() {
    document.querySelectorAll('#q1 input[type="checkbox"]').forEach(cb => {
      cb.addEventListener('change', function () {
        const checked = Array.from(document.querySelectorAll('#q1 input[type="checkbox"]:checked')).map(c => c.value);
        $('q2aBlock').classList.toggle('hidden', !checked.includes('student'));
        $('q2bBlock').classList.toggle('hidden', !checked.includes('professional'));
      });
    });
  }

  // ===== Init =====
  document.addEventListener('DOMContentLoaded', async function () {
    initQ1Listener();

    // Restore previously saved answers
    const saved = await chrome.storage.sync.get('questionnaireAnswers');
    if (saved.questionnaireAnswers) {
      restoreAnswers(saved.questionnaireAnswers);
    }

    showStep(1);

    $('btnNext').addEventListener('click', goNext);
    $('btnBack').addEventListener('click', goBack);
    $('btnSkip').addEventListener('click', goSkip);
    $('btnConfirm').addEventListener('click', confirmAndSave);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && currentStep <= 3) {
        e.preventDefault();
        goNext();
      }
    });
  });

})();
