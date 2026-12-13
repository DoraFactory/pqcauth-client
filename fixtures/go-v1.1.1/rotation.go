// Run from a Dora Vota v1.1.1 checkout: go run /path/to/rotation.go
// Synthetic public wire values only. No keys or transactions are created.
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"

	"github.com/DoraFactory/doravota/x/pqcauth/types"
	codectypes "github.com/cosmos/cosmos-sdk/codec/types"
)

func digest(data []byte, err error) string {
	if err != nil {
		panic(err)
	}
	return fmt.Sprintf("%x", sha256.Sum256(data))
}

func main() {
	pub := bytes.Repeat([]byte{3}, 1952)
	proof := bytes.Repeat([]byte{4}, 3309)
	const owner = "dora1urh32mwj85y4xx6urqknps9zzcjhd8kvrm4254"
	const algo = types.Algorithm_ALGORITHM_ML_DSA_65
	doc := types.KeyProofDocV1{FormatVersion: 1, NetworkId: bytes.Repeat([]byte{2}, 32), ChainId: "vota-testnet", Owner: owner, ProposedKeyId: 14, Algorithm: algo, PublicKey: pub, Role: types.KeyRole_KEY_ROLE_SIGNING, Purpose: types.PurposeRotateSigning, CurrentPolicyVersion: 7}
	msg := &types.MsgRotateKey{Owner: owner, ExpectedNewKeyId: 14, NewAlgorithm: algo, NewPublicKey: pub, NewKeyProof: proof}
	envelope, err := codectypes.NewAnyWithValue(msg)
	if err != nil {
		panic(err)
	}
	if err := json.NewEncoder(os.Stdout).Encode(map[string]string{"proof_doc_sha256": digest(types.MarshalKeyProofDocV1(doc)), "rotate_any_sha256": digest(envelope.Marshal())}); err != nil {
		panic(err)
	}
}
