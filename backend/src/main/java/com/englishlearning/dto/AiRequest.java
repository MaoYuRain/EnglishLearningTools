package com.englishlearning.dto;

import lombok.Data;

import java.util.List;

@Data
public class AiRequest {

    private String context;
    private List<String> toBeExplainedList;
    private String toBeExplainedSentence;
}
