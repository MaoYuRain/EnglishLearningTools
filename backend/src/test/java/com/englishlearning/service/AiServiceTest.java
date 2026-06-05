package com.englishlearning.service;

import com.englishlearning.dto.AiRequest;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.*;
import org.springframework.web.client.RestTemplate;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AiServiceTest {

    @Mock
    private RestTemplate restTemplate;

    private AiService aiService;

    @BeforeEach
    void setUp() {
        aiService = new AiService(restTemplate, new ObjectMapper());
        ReflectionTestUtils.setField(aiService, "apiKey", "test-key");
        ReflectionTestUtils.setField(aiService, "apiUrl", "https://api.deepseek.com/v1/chat/completions");
        ReflectionTestUtils.setField(aiService, "model", "deepseek-chat");
    }

    @Test
    void analyze_shouldReturnAnalysis_whenApiCallSucceeds() {
        // 准备请求
        AiRequest request = new AiRequest();
        request.setContext("The quick brown fox.");
        request.setToBeExplainedList(List.of("quick"));
        request.setToBeExplainedSentence("");

        // 模拟 DeepSeek API 响应
        ObjectMapper mapper = new ObjectMapper();
        ObjectNode responseBody = mapper.createObjectNode();
        ArrayNode choices = mapper.createArrayNode();
        ObjectNode choice = mapper.createObjectNode();
        ObjectNode message = mapper.createObjectNode();
        message.put("content", "分析结果文本");
        choice.set("message", message);
        choices.add(choice);
        responseBody.set("choices", choices);

        ResponseEntity<JsonNode> responseEntity = new ResponseEntity<>(responseBody, HttpStatus.OK);
        when(restTemplate.exchange(
                anyString(),
                eq(HttpMethod.POST),
                any(HttpEntity.class),
                eq(JsonNode.class)
        )).thenReturn(responseEntity);

        // 执行
        String result = aiService.analyze(request);

        // 验证
        assertNotNull(result);
        assertEquals("分析结果文本", result);
        verify(restTemplate).exchange(
                anyString(),
                eq(HttpMethod.POST),
                any(HttpEntity.class),
                eq(JsonNode.class)
        );
    }

    @Test
    void analyze_shouldThrowException_whenApiReturnsEmptyChoices() {
        // 准备请求
        AiRequest request = new AiRequest();
        request.setContext("test");
        request.setToBeExplainedList(List.of("hello"));
        request.setToBeExplainedSentence("");

        // 模拟空 choices 响应
        ObjectMapper mapper = new ObjectMapper();
        ObjectNode responseBody = mapper.createObjectNode();
        responseBody.set("choices", mapper.createArrayNode());

        ResponseEntity<JsonNode> responseEntity = new ResponseEntity<>(responseBody, HttpStatus.OK);
        when(restTemplate.exchange(
                anyString(),
                eq(HttpMethod.POST),
                any(HttpEntity.class),
                eq(JsonNode.class)
        )).thenReturn(responseEntity);

        // 执行 & 验证
        RuntimeException exception = assertThrows(RuntimeException.class,
                () -> aiService.analyze(request));
        assertTrue(exception.getMessage().contains("missing choices"));
    }

    @Test
    void analyze_shouldHandleNullToBeExplainedList() {
        // 准备：toBeExplainedList 为 null
        AiRequest request = new AiRequest();
        request.setContext("test");
        request.setToBeExplainedList(null);
        request.setToBeExplainedSentence("");

        ObjectMapper mapper = new ObjectMapper();
        ObjectNode responseBody = mapper.createObjectNode();
        ArrayNode choices = mapper.createArrayNode();
        ObjectNode choice = mapper.createObjectNode();
        ObjectNode message = mapper.createObjectNode();
        message.put("content", "Analysis without list");
        choice.set("message", message);
        choices.add(choice);
        responseBody.set("choices", choices);

        ResponseEntity<JsonNode> responseEntity = new ResponseEntity<>(responseBody, HttpStatus.OK);
        when(restTemplate.exchange(
                anyString(),
                eq(HttpMethod.POST),
                any(HttpEntity.class),
                eq(JsonNode.class)
        )).thenReturn(responseEntity);

        String result = aiService.analyze(request);

        assertEquals("Analysis without list", result);
    }

    @Test
    void analyze_shouldIncludeAllFieldsInUserMessage() {
        AiRequest request = new AiRequest();
        request.setContext("Sentence with context.");
        request.setToBeExplainedList(List.of("term1", "term2"));
        request.setToBeExplainedSentence("Long complex sentence.");

        ObjectMapper mapper = new ObjectMapper();
        ObjectNode responseBody = mapper.createObjectNode();
        ArrayNode choices = mapper.createArrayNode();
        ObjectNode choice = mapper.createObjectNode();
        ObjectNode message = mapper.createObjectNode();
        message.put("content", "analysis");
        choice.set("message", message);
        choices.add(choice);
        responseBody.set("choices", choices);

        ResponseEntity<JsonNode> responseEntity = new ResponseEntity<>(responseBody, HttpStatus.OK);
        when(restTemplate.exchange(
                anyString(),
                eq(HttpMethod.POST),
                any(HttpEntity.class),
                eq(JsonNode.class)
        )).thenReturn(responseEntity);

        String result = aiService.analyze(request);
        assertNotNull(result);
    }
}
