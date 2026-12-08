var SubDb = require("subdb");

module.exports = function(RED) {
  function GetSubNode(config) {
    RED.nodes.createNode(this, config);
    var node = this;
    function notFound() {
      node.status({ fill: "yellow", shape: "ring", text: "no subtitle found" });
    }
    node.on("input", function(msg) {
      var videoFile = msg.payload;
      var srtFile = videoFile.replace(/\.\w*$/, ".srt");

      var subdb = new SubDb();
      subdb.computeHash(videoFile, function(err, res) {
        if (err) {
          node.error(err, msg);
          return;
        }

        var hash = res;
        subdb.api.search_subtitles(hash, function(err, res) {
          if (err) {
            node.error(err, msg);
            return;
          }
          if (!res) {
            notFound();
            return;
          }

          subdb.api.download_subtitle(hash, res.join(","), srtFile, function(
            err,
            res
          ) {
            if (err) {
              node.error(err, msg);
              return;
            }
            if (!res) {
              notFound();
              return;
            }

            node.status({ fill: "green", shape: "dot", text: srtFile });
          });
        });
      });
    });
  }
  RED.nodes.registerType("get-subs", GetSubNode);
};
