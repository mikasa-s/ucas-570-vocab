# Pronunciation audio

The audio files contain synthetic American English pronunciations of the vocabulary and its example sentences. They contain audio only.

- `female` uses the Piper `en_US-ljspeech-medium` female voice, trained by Bryce Beattie using the public-domain [LJ Speech Dataset](https://keithito.com/LJ-Speech-Dataset/). [Voice model card](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/ljspeech/medium/MODEL_CARD)
- `male` uses the Piper `en_US-john-medium` male voice, trained by Bryce Beattie from the Kristin model using public-domain [LibriVox](https://librivox.org/) readings. [Voice model card](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/john/medium/MODEL_CARD)
- Inference used [Piper TTS](https://github.com/OHF-Voice/piper1-gpl) with eSpeak NG phonemization. [Model training notes](https://brycebeattie.com/files/tts/)
