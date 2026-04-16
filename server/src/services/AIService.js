const axios = require('axios');

class AIService {
  constructor() {}

  _extractContent(response) {
    const choices = response.data?.choices;
    if (!choices || !Array.isArray(choices) || choices.length === 0) {
      throw new Error('AI returned empty choices array');
    }
    const message = choices[0]?.message;
    if (!message || typeof message.content !== 'string') {
      throw new Error(`AI returned malformed message object: ${JSON.stringify(message).substring(0, 200)}`);
    }
    return message.content;
  }

  async complete(prompt, userConfig) {
    const {
      provider = 'saia',
      apiKey,
      endpoint = 'https://chat-ai.academiccloud.de/v1',
      model = 'llama-3.3-70b-instruct',
      temperature = 0.7,
      maxTokens = 2048,
      timeout = parseInt(process.env.AI_TIMEOUT_MS) || 60000
    } = userConfig || {};

    const baseUrl = endpoint.replace(/\/$/, '');

    try {
      const response = await axios.post(
        `${baseUrl}/chat/completions`,
        {
          model,
          messages: [
            { role: 'system', content: 'You are an expert assistant for the HPC Certification Forum Skill Tree project.' },
            { role: 'user', content: prompt }
          ],
          temperature,
          max_tokens: maxTokens
        },
        {
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
          },
          timeout
        }
      );

      return this._extractContent(response);
    } catch (err) {
      throw new Error(`AI completion failed: ${err.response?.data?.error?.message || err.message}`);
    }
  }

  async completeText(prompt, userConfig) {
    const {
      provider = 'saia',
      apiKey,
      endpoint = 'https://chat-ai.academiccloud.de/v1',
      model = 'llama-3.3-70b-instruct',
      temperature = 0.7,
      maxTokens = 2048
    } = userConfig || {};

    const baseUrl = endpoint.replace(/\/$/, '');

    try {
      const response = await axios.post(
        `${baseUrl}/chat/completions`,
        {
          model,
          messages: [
            { role: 'system', content: 'You are an expert assistant for the HPC Certification Forum Skill Tree project.' },
            { role: 'user', content: prompt }
          ],
          temperature,
          max_tokens: maxTokens
        },
        {
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
          },
          timeout: 60000
        }
      );

      return this._extractContent(response);
    } catch (err) {
      throw new Error(`AI completion failed: ${err.response?.data?.error?.message || err.message}`);
    }
  }

  async embed(texts, userConfig) {
    const {
      provider = 'saia',
      apiKey,
      endpoint = 'https://chat-ai.academiccloud.de/v1',
      embeddingModel = 'e5-mistral-7b-instruct'
    } = userConfig || {};

    const baseUrl = endpoint.replace(/\/$/, '');

    try {
      const input = Array.isArray(texts) ? texts : [texts];
      const response = await axios.post(
        `${baseUrl}/embeddings`,
        {
          model: embeddingModel,
          input,
          encoding_format: 'float'
        },
        {
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
          },
          timeout: 60000
        }
      );

      const dataItems = response.data?.data;
      if (!dataItems || !Array.isArray(dataItems) || dataItems.length === 0) {
        throw new Error('AI returned empty embeddings array');
      }

      return dataItems.map(d => {
        if (!d.embedding || !Array.isArray(d.embedding)) {
          throw new Error('Embedding item missing embedding field');
        }
        return d.embedding;
      });
    } catch (err) {
      throw new Error(`Embedding failed: ${err.response?.data?.error?.message || err.message}`);
    }
  }

  async testConnection(userConfig) {
    try {
      const result = await this.completeText(
        'Reply with exactly: CONNECTION_TEST_SUCCESS',
        { ...userConfig, maxTokens: 10 }
      );
      return result.includes('CONNECTION_TEST_SUCCESS');
    } catch {
      return false;
    }
  }
}

module.exports = { AIService };
