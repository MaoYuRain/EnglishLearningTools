package com.englishlearning.dto;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class ApiResponseTest {

    @Test
    void success_shouldReturnCode200AndData() {
        ApiResponse<String> response = ApiResponse.success("hello");

        assertEquals(200, response.getCode());
        assertEquals("success", response.getMessage());
        assertEquals("hello", response.getData());
    }

    @Test
    void success_shouldReturnCustomMessage() {
        ApiResponse<String> response = ApiResponse.success("custom msg", "data");

        assertEquals(200, response.getCode());
        assertEquals("custom msg", response.getMessage());
        assertEquals("data", response.getData());
    }

    @Test
    void error_shouldReturnGivenCodeAndMessage() {
        ApiResponse<Void> response = ApiResponse.error(400, "bad request");

        assertEquals(400, response.getCode());
        assertEquals("bad request", response.getMessage());
        assertNull(response.getData());
    }

    @Test
    void error_shouldReturnWithData() {
        ApiResponse<String> response = ApiResponse.error(500, "error", "detail");

        assertEquals(500, response.getCode());
        assertEquals("error", response.getMessage());
        assertEquals("detail", response.getData());
    }
}
