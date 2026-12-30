# Launch checklist

Everything here is prepared. The steps below publish it, so a person takes them.

1. Push to `main` and wait for the `ci` workflow. The workflow also has to pass on the pull request first.
2. Run the `release` workflow by hand once. It builds without publishing, and is the first time the macOS and Windows builds link and run.
3. Tag: `git tag v0.1.0 && git push origin v0.1.0`. The workflow publishes the archives with `SHA256SUMS.txt`. The GitHub Action downloads its binary from that release, so it works only after this step.
4. Open a pull request on [awesome-blood](https://github.com/hashgraph-online/awesome-blood) that adds this line to *Command-Line Tools*, in alphabetical order:

   ```markdown
   - [Hemostat](https://github.com/MO22BARY/hemostat) - HTTP and PostgreSQL record and replay proxy that reports differences between builds and reduces failing recordings to a minimal sequence of requests.
   ```

5. Submit the same description to madewithblood.com.
6. Publish [the article](redactor-proof.md) and [the video](../assets/demo.mp4). `demo/video.py` makes the video again from a real run.
