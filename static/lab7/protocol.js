function downloadLog(participant, runs, retries) {
  const summaries = [];
  const events = [];
  for (const run of runs) {
    const start = run[0];
    const scenario = start.scenario;
    const attempts = [...retries.filter(attempt => attempt[0].scenario === scenario), run];
    summaries.push({
      type: 'scenario_summary', participant, scenario, name: Lab.scenarios[scenario].name,
      duration_seconds: (Date.parse(run.at(-1).timestamp) - Date.parse(start.timestamp)) / 1000,
      attempts: attempts.length
    });
    attempts.forEach((attempt, index) => {
      for (const event of attempt) events.push({type: 'event', attempt: index + 1, ...event});
    });
  }
  const lines = [...summaries, ...events].map(record => JSON.stringify(record));
  downloadFile('weather-' + participant + '.jsonl', lines.join('\n') + '\n', 'application/x-ndjson;charset=utf-8');
}
