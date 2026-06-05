package com.englishlearning.service;

import com.englishlearning.config.DeepSeekClient;
import com.englishlearning.dto.AiRequest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;

/**
 * AI 分析服务：加载 system prompt + 组装 user message → 调 DeepSeek API → 返回结果。
 *
 * callDeepSeek() 已抽取到 {@link DeepSeekClient}，使 AOP 可以拦截 API 调用。
 */
@Service
public class AiService {

    private final DeepSeekClient deepSeekClient;

    public AiService(DeepSeekClient deepSeekClient) {
        this.deepSeekClient = deepSeekClient;
    }

    /**
     * 分析英语文本
     */
    public String analyze(AiRequest request) {
        // 1. 加载 system prompt
        String systemPrompt = loadSystemPrompt();

        // 2. 组装 user message
        String userMessage = buildUserMessage(request);

        // 3. 调用 DeepSeek API（通过 DeepSeekClient，AOP 可拦截）
        return deepSeekClient.callDeepSeek(systemPrompt, userMessage);
    }

    /**
     * 从 classpath 加载 prompts/anki-v10.txt 作为 system prompt
     */
    private String loadSystemPrompt() {
        try {
            ClassPathResource resource = new ClassPathResource("prompts/anki-v10.txt");
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(resource.getInputStream(), StandardCharsets.UTF_8))) {
                return reader.lines().collect(Collectors.joining("\n"));
            }
        } catch (Exception e) {
            throw new RuntimeException("Failed to load system prompt from classpath: prompts/anki-v10.txt", e);
        }
    }

    /**
     * 组装 user message：context + 词汇列表 + 长难句
     */
    String buildUserMessage(AiRequest request) {
        List<String> parts = new ArrayList<>();

        if (request.getContext() != null && !request.getContext().isBlank()) {
            parts.add(request.getContext());
        }

        if (request.getToBeExplainedList() != null && !request.getToBeExplainedList().isEmpty()) {
            parts.add("需要解释的词汇：" + String.join(", ", request.getToBeExplainedList()));
        }

        if (request.getToBeExplainedSentence() != null && !request.getToBeExplainedSentence().isBlank()) {
            parts.add("长难句：" + request.getToBeExplainedSentence());
        }

        return String.join("\n\n", parts);
    }
}
