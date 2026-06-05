package com.englishlearning.service;

import com.englishlearning.dto.AiRequest;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.*;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class AiService {

    @Value("${deepseek.api-key}")
    private String apiKey;

    @Value("${deepseek.api-url}")
    private String apiUrl;

    @Value("${deepseek.model}")
    private String model;

    private final RestTemplate restTemplate;
    private final ObjectMapper objectMapper;

    public AiService(RestTemplate restTemplate, ObjectMapper objectMapper) {
        this.restTemplate = restTemplate;
        this.objectMapper = objectMapper;
    }

    /**
     * 分析英语文本：加载 system prompt + 组装 user message → 调 DeepSeek API → 返回结果
     */
    public String analyze(AiRequest request) {
        // 1. 加载 system prompt
        String systemPrompt = loadSystemPrompt();

        // 2. 组装 user message
        String userMessage = buildUserMessage(request);

        // 3. 调用 DeepSeek API
        return callDeepSeek(systemPrompt, userMessage);
    }

    /**
     * 从 classpath 加载 prompts/anki-v9.txt 作为 system prompt
     */
    private String loadSystemPrompt() {
        try {
            ClassPathResource resource = new ClassPathResource("prompts/anki-v9.txt");
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(resource.getInputStream(), StandardCharsets.UTF_8))) {
                return reader.lines().collect(Collectors.joining("\n"));
            }
        } catch (Exception e) {
            throw new RuntimeException("Failed to load system prompt from classpath: prompts/anki-v9.txt", e);
        }
    }

    /**
     * 组装 user message：context + 词汇列表 + 长难句
     */
    private String buildUserMessage(AiRequest request) {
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

    /**
     * 调用 DeepSeek Chat API
     */
    private String callDeepSeek(String systemPrompt, String userMessage) {
        // 构建请求体
        Map<String, Object> requestBody = new HashMap<>();
        requestBody.put("model", model);

        List<Map<String, String>> messages = new ArrayList<>();
        messages.add(Map.of("role", "system", "content", systemPrompt));
        messages.add(Map.of("role", "user", "content", userMessage));
        requestBody.put("messages", messages);

        // 设置请求头
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(apiKey);

        HttpEntity<Map<String, Object>> entity = new HttpEntity<>(requestBody, headers);

        // 发送请求
        ResponseEntity<JsonNode> response = restTemplate.exchange(
                apiUrl,
                HttpMethod.POST,
                entity,
                JsonNode.class
        );

        // 解析响应
        JsonNode responseBody = response.getBody();
        if (responseBody == null) {
            throw new RuntimeException("DeepSeek API returned empty response");
        }

        // 提取 choices[0].message.content
        JsonNode choices = responseBody.get("choices");
        if (choices == null || !choices.isArray() || choices.isEmpty()) {
            throw new RuntimeException("DeepSeek API response missing choices: " + responseBody);
        }

        JsonNode message = choices.get(0).get("message");
        if (message == null) {
            throw new RuntimeException("DeepSeek API response missing message in choice");
        }

        JsonNode content = message.get("content");
        if (content == null) {
            throw new RuntimeException("DeepSeek API response missing content in message");
        }

        return content.asText();
    }
}
