import React from 'react'
import {Composition, registerRoot} from 'remotion'
import {FPS, LENGTH} from './direction'
import {Film} from './Film'
import {Wall, wallFrames} from './Wall'

const song = {bpm: 126.9, first: 0.2, drop: 40}

registerRoot(() => (
	<>
		<Composition id="Reveal" component={Film} durationInFrames={LENGTH} fps={FPS} width={1920} height={1080} defaultProps={{sound: false}} />
		<Composition id="Wall" component={Wall} durationInFrames={wallFrames(song)} calculateMetadata={({props}) => ({durationInFrames: wallFrames(props)})} fps={FPS} width={1080} height={1920} defaultProps={song} />
	</>
))
