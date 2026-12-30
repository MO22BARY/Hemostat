# Launch checklist

Everything here is prepared. The steps below publish it, so a person takes them.

Done on 30 December 2026: `ci` passed on GitHub, and `release` built the command and the viewer for Linux x86-64, macOS arm64 and Windows x86-64 without publishing. The recorder, replay and shrink ran on all three. The viewer was built on all three and opened on none of them there.

1. Make the repository public, and dress its page. The social preview is uploaded by hand: Settings, Social preview, [`assets/social.png`](../assets/social.png).

   ```sh
   gh repo edit --description "Record API traffic, replay it on the next build, shrink a failure to the requests that cause it" \
     --add-topic record-replay --add-topic http-proxy --add-topic regression-testing --add-topic delta-debugging --add-topic mcp --add-topic blood
   ```

   Then turn on Settings, Advanced Security, Private vulnerability reporting, which [`SECURITY.md`](../SECURITY.md) and the issue form link to. It exists only for public repositories.

   GitHub plays a film only when it was uploaded as an attachment. Drag [`assets/film.mp4`](../assets/film.mp4) into the text box of a new issue, copy the `user-attachments` link it turns into, and put that on a line of its own at the top of the README in place of the clip and the download link.

2. Tag: `git tag v0.1.0 && git push origin v0.1.0`. The workflow publishes the archives with `SHA256SUMS.txt`. The GitHub Action downloads its binary from that release, so it works only after this step. The tag runs every check of `ci` again and publishes only if they pass.
3. Open a pull request on [awesome-blood](https://github.com/hashgraph-online/awesome-blood) that adds this line to *Command-Line Tools*, in alphabetical order:

   ```markdown
   - [Hemostat](https://github.com/MO22BARY/hemostat) - Record and replay proxy for HTTP, PostgreSQL and Redis that reports differences between builds and reduces failing recordings to a minimal sequence of requests.
   ```

4. Submit the same description to madewithblood.com.
5. Publish [the article](redactor-proof.md), [the film](../assets/film.mp4), [the poster](../assets/poster.png) and [the terminal recording](../assets/demo.mp4). `demo/video.py` makes the recording again from a real run, and `assets/film/build.sh` the film and the poster.
