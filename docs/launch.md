# Launch checklist

Done on 30 December 2026:

- The repository is public, with its description, topics, social preview and private vulnerability reporting.
- `v0.1.0` is released for Linux x86-64, macOS arm64 and Windows x86-64. The recorder, replay and shrink ran on all three. The viewer was built on all three and opened on none of them there.
- The film plays at the top of the README. GitHub plays only uploaded attachments, and this one belongs to [issue 4](https://github.com/MO22BARY/hemostat/issues/4), so do not delete that issue. After a change to the film, post the new file in an issue and swap the link.

Still to do, by a person, because each step publishes something elsewhere:

1. Open a pull request on [awesome-blood](https://github.com/hashgraph-online/awesome-blood) that adds this line to *Command-Line Tools*, in alphabetical order:

   ```markdown
   - [Hemostat](https://github.com/MO22BARY/hemostat) - Record and replay proxy for HTTP, PostgreSQL and Redis that reports differences between builds and reduces failing recordings to a minimal sequence of requests.
   ```

2. Submit the same description to madewithblood.com.
3. Publish [the article](redactor-proof.md), [the film](../assets/film.mp4) or its [short clip](../assets/film.gif), [the poster](../assets/poster.png) and [the terminal recording](../assets/demo.mp4). `demo/video.py` makes the recording again from a real run, and `assets/film/build.sh` the film and the poster.
