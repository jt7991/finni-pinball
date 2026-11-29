routerAdd('GET', '/api/finni/callouts/{line}', (e) => {
  const line = e.request.pathValue('line');
  const text = e.request.url.query().get('text');
  e.response.header().set('Cache-Control', 'no-store');
  if (!/^[a-z0-9_-]{1,100}$/.test(line) || !text || text.length > 500) {
    throw new NotFoundError();
  }
  const [take] = $app.findRecordsByFilter('voice_takes',
    'status = "published" && line_id = {:line} && line_text = {:text}',
    '-created,-id', 1, 0, {line, text});
  if (!take) throw new NotFoundError();
  const files = $app.newFilesystem();
  try {
    const filename = take.getString('processed');
    const reader = files.getReader(take.baseFilesPath() + '/' + filename);
    e.response.header().set('X-Finni-Take', take.id + '/' + filename);
    try {
      return e.stream(200, 'audio/wav', reader);
    } finally {
      reader.close();
    }
  } finally {
    files.close();
  }
});

routerAdd('GET', '/api/finni/callouts', (e) => {
  const lines = arrayOf(new DynamicModel({line_id: ''}));
  $app.db().newQuery("SELECT DISTINCT line_id FROM voice_takes WHERE status = 'published'").all(lines);
  e.response.header().set('Cache-Control', 'no-store');
  return e.json(200, lines.map(row => row.line_id));
});

onRecordCreate((e) => {
  if (e.record.getString('status') === 'published') {
    const [take] = e.app.findRecordsByFilter('voice_takes',
      'status = "published" && line_id = {:line} && line_text = {:text}', '-created,-id', 1, 0,
      {line: e.record.getString('line_id'), text: e.record.getString('line_text')});
    if (take && take.getString('contributor') !== e.record.getString('contributor')) {
      throw new BadRequestError('Only the contributor who recorded this callout can replace it.');
    }
  }
  e.next();
}, 'voice_takes');
