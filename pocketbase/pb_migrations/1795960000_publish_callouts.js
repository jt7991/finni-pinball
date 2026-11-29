migrate((app) => {
  const takes = app.findCollectionByNameOrId('voice_takes');
  const status = takes.fields.getByName('status');
  status.values = [...status.values, 'published'];
  takes.createRule = takes.createRule.replace('status = "pending"', '(status = "pending" || status = "published")');
  takes.addIndex('idx_voice_published_line', false, 'status, line_id, line_text, created, id', '');
  app.save(takes);
}, (app) => {
  app.db().newQuery("UPDATE voice_takes SET status = 'pending' WHERE status = 'published'").execute();
  const takes = app.findCollectionByNameOrId('voice_takes');
  takes.fields.getByName('status').values = ['pending', 'approved', 'needs-retake'];
  takes.createRule = takes.createRule.replace('(status = "pending" || status = "published")', 'status = "pending"');
  takes.removeIndex('idx_voice_published_line');
  app.save(takes);
});
