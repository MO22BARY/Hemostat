DROP TABLE IF EXISTS posts; DROP TABLE IF EXISTS authors;
CREATE TABLE authors(id serial PRIMARY KEY, name text NOT NULL);
CREATE TABLE posts(id serial PRIMARY KEY, title text NOT NULL, author_id int NOT NULL REFERENCES authors);
INSERT INTO authors(name) SELECT 'Author ' || n FROM generate_series(1, 5) n;
INSERT INTO posts(title, author_id) SELECT 'Post ' || n, 1 + n % 5 FROM generate_series(1, 50) n;
