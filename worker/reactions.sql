-- one row per browser per movie: pressing a button sets the row, it never adds another
CREATE TABLE IF NOT EXISTS reactions (
  movie INTEGER NOT NULL,
  visitor TEXT NOT NULL,
  net TEXT NOT NULL,
  watched INTEGER NOT NULL,
  loved INTEGER NOT NULL,
  PRIMARY KEY (movie, visitor)
);
CREATE INDEX IF NOT EXISTS reactions_net ON reactions (movie, net);
CREATE TABLE IF NOT EXISTS hits (net TEXT NOT NULL, hour INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (net, hour));
